import "server-only";
import { Prisma, type OnlinePayment, type PayGateway } from "@prisma/client";
import { db, lockRow, type Tx } from "../db";
import { ACC, ensureDefaultAccounts, postJournal, type PostLine } from "../accounts";
import { OpError } from "../errors";
import { addDays } from "../format";
import { splitTax } from "../bank/match";
import { postSale, saleLines, voidSaleTx, type CartLine, type SaleLine } from "../inventory-ops";
import { posTotals } from "../tax";
import { PayClient, PayError, payConfig, type BalanceTxn, type Charge, type Payout, type Refund, type Session } from "./client";
import { cr, dr, feeLines, feeTaxOf, kindOf, linkParams, methodName, methodsFor, MIN_YEN, splitRefund } from "./rules";

const SRC = "オンライン決済";
const HOUR = 3600_000;
const at = (sec: number) => new Date(sec * 1000);
type Cart = { warehouseId: string; cashier: string; lines: SaleLine[] };

function client() {
  const c = payConfig();
  if (!c) throw new PayError("Stripe のキーが設定されていません");
  return { cfg: c, api: new PayClient(c) };
}

/** 接続済みの設定。キーを入れ替えたとき（テスト→本番）は、つなぎ直すまで使わない */
export async function activeGateway(cid: string): Promise<PayGateway | null> {
  const c = payConfig();
  if (!c) return null;
  const g = await db.payGateway.findUnique({ where: { companyId: cid } });
  return g && g.livemode === c.livemode ? g : null;
}
async function needGateway(cid: string) {
  const g = await activeGateway(cid);
  if (!g) throw new OpError("オンライン決済がまだ接続されていません。「経理 → オンライン決済」で接続してください。");
  return g;
}

const memo = (livemode: boolean, s: string) => (livemode ? s : `【テスト】${s}`);

/* ───────── 接続 ───────── */

export async function connectGateway(cid: string) {
  const { cfg, api } = client();
  const bal = await api.request<{ available: { amount: number; currency: string }[]; pending: { amount: number; currency: string }[] }>("GET", "/balance");
  await api.request("GET", "/balance_transactions", { limit: 1 });
  await api.request("GET", "/payouts", { limit: 1 });
  await api.request("GET", "/checkout/sessions", { limit: 1 });
  const before = [...bal.available, ...bal.pending].filter((b) => b.currency === "jpy").reduce((a, b) => a + b.amount, 0);
  await db.$transaction(async (tx) => {
    // 同じ Stripe の入出金を2つの会社の帳簿に付けないため、つなげるのは1社だけ
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7250135)`;
    const other = await tx.payGateway.findFirst({ where: { companyId: { not: cid } }, include: { company: { select: { name: true } } } });
    if (other) throw new OpError(`このStripeは「${other.company.name}」につながっています。先にそちらの接続を解除してください。`);
    await ensureDefaultAccounts(tx, cid);
    const g = await tx.payGateway.findUnique({ where: { companyId: cid } });
    if (!g) await tx.payGateway.create({ data: { companyId: cid, livemode: cfg.livemode } });
    else if (g.livemode !== cfg.livemode) {
      await tx.payGateway.update({ where: { id: g.id }, data: { livemode: cfg.livemode, startAt: new Date(), lastSyncAt: null, lastError: null } });
      await tx.onlinePayment.updateMany({ where: { companyId: cid, livemode: g.livemode, status: { in: ["OPEN", "WAITING"] } }, data: { status: "CLOSED", closedAt: new Date(0) } });
      await tx.payTxn.updateMany({ where: { companyId: cid, status: "PENDING" }, data: { status: "REVIEW", note: "キーを切り替えたため、振込を確認できませんでした" } });
    }
  });
  return { env: cfg.env, before };
}

export async function disconnectGateway(cid: string) {
  if (await db.onlinePayment.count({ where: { companyId: cid, status: { in: ["OPEN", "WAITING"] } } })) throw new OpError("支払い待ちのリンクが残っています。先に受付を止めてください。");
  if (await db.payTxn.count({ where: { companyId: cid, status: "PENDING" } })) throw new OpError("銀行への振込を待っているお金があります。着金してから解除してください。");
  await db.payGateway.deleteMany({ where: { companyId: cid } });
}

/* ───────── 支払いリンク ───────── */

async function openLink(p: OnlinePayment, g: PayGateway, name: string, thanks: string) {
  const { api } = client();
  try {
    const l = await api.request<{ id: string; url: string }>("POST", "/payment_links", linkParams({ id: p.id, name, amount: p.amount, methods: methodsFor(p.kind as "invoice" | "pos", p.amount, g), thanks }), `ai-soumu-${p.id}`);
    return await db.onlinePayment.update({ where: { id: p.id }, data: { linkId: l.id, url: l.url } });
  } catch (e) {
    await db.onlinePayment.deleteMany({ where: { id: p.id, linkId: null } });
    if (e instanceof PayError && e.status === 400) throw new PayError(`${e.message} コンビニ払いや PayPay は、Stripe の管理画面で利用の申し込みが済んでいるか確認してください。`, 400);
    throw e;
  }
}

/** 請求書の残額を支払えるリンクを作る（1つの請求書に、有効なリンクは1つだけ） */
export async function createInvoiceLink(cid: string, invoiceId: string) {
  const g = await needGateway(cid);
  const { p, inv } = await db.$transaction(async (tx) => {
    await lockRow(tx, "Invoice", invoiceId);
    const inv = await tx.invoice.findFirst({ where: { id: invoiceId, companyId: cid }, include: { company: { select: { name: true } } } });
    if (!inv) throw new OpError("請求書が見つかりません");
    if (inv.status !== "ISSUED" && inv.status !== "PARTIAL") throw new OpError("発行済みで入金待ちの請求書だけ、支払いリンクを作れます");
    if (await tx.onlinePayment.count({ where: { invoiceId, status: { in: ["OPEN", "WAITING"] } } })) throw new OpError("この請求書の支払いリンクはすでにあります");
    const amount = inv.total - inv.paid;
    if (amount < MIN_YEN) throw new OpError(`オンラインで支払えるのは${MIN_YEN}円からです`);
    return { inv, p: await tx.onlinePayment.create({ data: { companyId: cid, kind: "invoice", invoiceId, amount, livemode: g.livemode } }) };
  });
  return { payment: await openLink(p, g, `請求書 ${inv.number}（${inv.company.name}）`, "お支払いありがとうございました。"), number: inv.number };
}

/** レジ：会計の内容を保存して、お客さまのスマホで支払うリンクを作る */
export async function startPosPayment(cid: string, a: { warehouseId: string; cart: CartLine[]; cashier: string }) {
  const g = await needGateway(cid);
  const co = await db.company.findUniqueOrThrow({ where: { id: cid }, select: { name: true } });
  const p = await db.$transaction(async (tx) => {
    if (!(await tx.warehouse.count({ where: { id: a.warehouseId, companyId: cid } }))) throw new OpError("レジの倉庫（店舗）が見つかりません");
    const lines = await saleLines(tx, cid, a.cart);
    const need = new Map<string, number>();
    for (const l of lines) need.set(l.productId, (need.get(l.productId) ?? 0) + l.qty);
    const levels = await tx.stockLevel.findMany({ where: { warehouseId: a.warehouseId, productId: { in: [...need.keys()] } } });
    for (const l of lines) if ((levels.find((x) => x.productId === l.productId)?.qty ?? 0) < need.get(l.productId)!) throw new OpError(`「${l.name}」の在庫が足りません`);
    const amount = posTotals(lines).total;
    if (amount < MIN_YEN) throw new OpError(`スマホ決済は${MIN_YEN}円から使えます`);
    const cart: Cart = { warehouseId: a.warehouseId, cashier: a.cashier, lines };
    return tx.onlinePayment.create({ data: { companyId: cid, kind: "pos", amount, livemode: g.livemode, cart: cart as unknown as Prisma.InputJsonValue } });
  });
  return openLink(p, g, `${co.name} お会計`, "お支払いが完了しました。レジの係にこの画面をお見せください。");
}

/* ───────── 支払いの確認と記帳 ───────── */

/** 支払い済みを帳簿に記録する。何度呼んでも1回だけ。別の支払いですでに済みなら false */
async function settle(cid: string, id: string, paid: { pi: string; when: Date; method: string }) {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "OnlinePayment", id);
    const p = await tx.onlinePayment.findFirst({ where: { id, companyId: cid } });
    if (!p) return false;
    if (p.paymentIntentId) return p.paymentIntentId === paid.pi;
    let excess = 0, posSaleId: string | null = null, target = "";
    if (p.kind === "invoice" && p.invoiceId) {
      await lockRow(tx, "Invoice", p.invoiceId);
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id: p.invoiceId } });
      const applied = Math.min(p.amount, Math.max(0, inv.total - inv.paid));
      excess = p.amount - applied; // 銀行振込と重なったときなど
      await postJournal(tx, cid, {
        date: paid.when, memo: memo(p.livemode, `${inv.number} オンライン入金（${paid.method}）${excess ? " 払いすぎ分は預り金" : ""}`), source: SRC, sourceRef: p.id,
        lines: [dr(ACC.gateway, p.amount), cr(ACC.ar, applied), cr(ACC.withheld, excess)],
      });
      if (applied) {
        await tx.payment.create({ data: { invoiceId: inv.id, amount: applied, paidOn: paid.when } });
        const sum = inv.paid + applied;
        await tx.invoice.update({ where: { id: inv.id }, data: { paid: sum, status: sum >= inv.total ? "PAID" : "PARTIAL" } });
      }
      target = inv.number;
    } else {
      const c = p.cart as unknown as Cart;
      const sale = await postSale(tx, cid, { ...c, method: paid.method, received: p.amount, at: paid.when, paid: true });
      posSaleId = sale.id;
      target = sale.number;
    }
    await tx.onlinePayment.update({ where: { id }, data: { status: "PAID", paymentIntentId: paid.pi, paidAt: paid.when, method: paid.method, excess, posSaleId } });
    await tx.auditLog.create({ data: { companyId: cid, userName: "オンライン決済（自動）", action: `支払いを確認 ${p.amount.toLocaleString()}円（${paid.method}）`, target } });
    return true;
  });
}

const paidOf = (ch: Charge, pi: string) => ({ pi, when: at(ch.created), method: methodName(ch.payment_method_details?.type) });

/** 1件の支払いを Stripe に確認する */
async function check(api: PayClient, p: OnlinePayment) {
  if (!p.linkId) return;
  const ss = await api.all<Session>("/checkout/sessions", { payment_link: p.linkId, expand: ["data.payment_intent.latest_charge"] });
  const paid = ss.find((s) => s.payment_status === "paid" && s.payment_intent?.latest_charge);
  if (paid) { await settle(p.companyId, p.id, paidOf(paid.payment_intent!.latest_charge!, paid.payment_intent!.id)); return; }
  const done = ss.find((s) => s.status === "complete" && s.payment_status === "unpaid");
  if (!done) return;
  // コンビニ：番号を発行して支払い待ち。期限が切れると requires_payment_method か canceled になる
  const lost = done.payment_intent && ["requires_payment_method", "canceled"].includes(done.payment_intent.status);
  if (lost) await db.onlinePayment.updateMany({ where: { id: p.id, status: { in: ["OPEN", "WAITING"] } }, data: { status: "CLOSED", closedAt: new Date() } });
  else await db.onlinePayment.updateMany({ where: { id: p.id, status: "OPEN" }, data: { status: "WAITING" } });
}

export async function refreshPayment(cid: string, id: string) {
  const p = await db.onlinePayment.findFirst({ where: { id, companyId: cid } });
  if (!p) throw new OpError("支払いが見つかりません");
  if (p.status === "PAID" || p.status === "REFUNDED" || !(await activeGateway(cid))) return p;
  await check(client().api, p);
  return db.onlinePayment.findUniqueOrThrow({ where: { id } });
}

async function close(api: PayClient, p: OnlinePayment) {
  if (p.linkId) {
    await api.request("POST", `/payment_links/${encodeURIComponent(p.linkId)}`, { active: false });
    // 支払い画面を開いたままのお客さまが、止めたあとに支払えないようにする
    for (const s of await api.all<Session>("/checkout/sessions", { payment_link: p.linkId, status: "open" }))
      await api.request("POST", `/checkout/sessions/${encodeURIComponent(s.id)}/expire`).catch((e) => { if (!(e instanceof PayError && e.status === 400)) throw e; });
    await check(api, p);
  }
  await db.onlinePayment.updateMany({ where: { id: p.id, status: "OPEN" }, data: { status: "CLOSED", closedAt: new Date() } });
}

/** 受付を止める。その間に支払われていたら、支払い済みとして記録する */
export async function closePayment(cid: string, id: string) {
  const p = await db.onlinePayment.findFirst({ where: { id, companyId: cid } });
  if (!p) throw new OpError("支払いが見つかりません");
  if (p.status === "OPEN") { await needGateway(cid); await close(client().api, p); }
  return db.onlinePayment.findUniqueOrThrow({ where: { id } });
}

/** 銀行振込などで残額が変わった請求書のリンクを止める（二重に支払われないように） */
export async function closeStale(cid: string) {
  if (!(await activeGateway(cid))) return;
  const open = await db.onlinePayment.findMany({ where: { companyId: cid, kind: "invoice", status: "OPEN", linkId: { not: null } } });
  if (!open.length) return;
  const invs = new Map((await db.invoice.findMany({ where: { id: { in: open.map((p) => p.invoiceId!) } } })).map((i) => [i.id, i]));
  const { api } = client();
  for (const p of open) {
    const i = invs.get(p.invoiceId!);
    if (!i || (i.status !== "ISSUED" && i.status !== "PARTIAL") || i.total - i.paid !== p.amount) await close(api, p);
  }
}
/** 入金を登録した画面から呼ぶ。止められなくても、入金の登録は成功のまま（次の自動確認でもう一度止める） */
export const closeStaleQuietly = (cid: string) => closeStale(cid).catch((e) => console.warn(`[オンライン決済] リンクを止められませんでした: ${(e as Error).message}`));

/* ───────── Stripe の残高の動き（手数料・返金・振込）の記帳 ───────── */

async function applyRefund(tx: Tx, cid: string, p: OnlinePayment, amount: number, when: Date): Promise<{ lines: PostLine[]; note: string }> {
  const refunded = p.refunded + amount;
  await tx.onlinePayment.update({ where: { id: p.id }, data: { refunded, status: refunded >= p.amount ? "REFUNDED" : "PAID" } });
  if (p.kind === "invoice") {
    const inv = await tx.invoice.findUniqueOrThrow({ where: { id: p.invoiceId! } });
    // 払いすぎて預り金にした分から先に返す
    const fromExcess = Math.min(amount, Math.max(0, p.excess - p.refunded));
    const back = amount - fromExcess;
    if (back) {
      await tx.payment.create({ data: { invoiceId: inv.id, amount: -back, paidOn: when } });
      const paid = inv.paid - back;
      await tx.invoice.update({ where: { id: inv.id }, data: { paid, status: paid <= 0 ? "ISSUED" : paid >= inv.total ? "PAID" : "PARTIAL" } });
    }
    return { lines: [dr(ACC.withheld, fromExcess), dr(ACC.ar, back), cr(ACC.gateway, amount)], note: `${inv.number} の返金` };
  }
  const sale = await tx.posSale.findUniqueOrThrow({ where: { id: p.posSaleId! }, include: { lines: true } });
  if (amount === p.amount && !sale.voided) {
    await voidSaleTx(tx, cid, sale.id, { creditCode: ACC.gateway, at: when });
    return { lines: [], note: `レジ ${sale.number} の返金（会計を取り消し、在庫を戻しました）` };
  }
  const parts = splitRefund(posTotals(sale.lines).byRate, amount);
  return { lines: [...parts.flatMap((r) => [dr(ACC.sales, r.net, r.rate), dr(ACC.taxReceived, r.tax, r.rate)]), cr(ACC.gateway, amount)], note: `レジ ${sale.number} の一部返金（在庫はそのまま）` };
}

async function findOurs(cid: string, pi: string | null | undefined) {
  return pi ? db.onlinePayment.findFirst({ where: { companyId: cid, paymentIntentId: pi } }) : null;
}

async function bookTxn(cid: string, g: PayGateway, t: BalanceTxn) {
  const kind = t.currency === "jpy" ? kindOf(t.type) : "other";
  const src = t.source && typeof t.source === "object" ? t.source : null;
  let ours: OnlinePayment | null = null;
  if (kind === "charge" && src) {
    const ch = src as Charge;
    const id = ch.metadata?.ai_soumu_payment;
    if (id && ch.payment_intent) await settle(cid, id, paidOf(ch, ch.payment_intent));
    ours = await findOurs(cid, ch.payment_intent);
  } else if (kind === "refund" && src) ours = await findOurs(cid, (src as Refund).payment_intent);

  await db.$transaction(async (tx) => {
    // 先に行を作る。すでにあれば（同時に動いた確認など）何もしない
    const feeTax = feeTaxOf(t);
    const made = await tx.payTxn.createMany({ data: [{ companyId: cid, extId: t.id, type: t.type, sourceId: src?.id ?? null, amount: t.amount, fee: t.fee, feeTax, at: at(t.created), status: "REVIEW", paymentId: ours?.id }], skipDuplicates: true });
    if (!made.count) return;
    let lines: PostLine[] = [], note = "", status = "POSTED", when = at(t.created);
    if (kind === "charge" && ours) note = "決済手数料";
    else if (kind === "refund" && ours && t.amount < 0) {
      await lockRow(tx, "OnlinePayment", ours.id);
      const p = await tx.onlinePayment.findUniqueOrThrow({ where: { id: ours.id } });
      if (p.invoiceId) await lockRow(tx, "Invoice", p.invoiceId);
      ({ lines, note } = await applyRefund(tx, cid, p, -t.amount, when));
    } else if (kind === "payout" && src) { status = "PENDING"; note = "銀行への振込（着金待ち）"; }
    else if (kind === "payoutBack") { lines = [dr(ACC.gateway, t.amount), cr(ACC.cash, t.amount)]; note = "銀行への振込が戻されました。Stripe の口座情報を確認してください"; }
    else if (kind === "fee") { lines = [cr(ACC.fee, t.amount), dr(ACC.gateway, t.amount)]; note = "Stripe の利用料"; }
    else if (kind === "tax") { lines = [cr(ACC.taxPaid, t.amount, 10), dr(ACC.gateway, t.amount)]; note = "Stripe の手数料の消費税"; }
    else { status = "REVIEW"; note = kind === "charge" ? "AI総務以外で受けた支払い" : kind === "refund" ? "AI総務以外で受けた支払いの返金" : (t.description ?? "確認が必要な入出金").slice(0, 200); }
    let journalId: string | undefined;
    if (status === "POSTED") {
      lines.push(...feeLines(t.fee, feeTax));
      journalId = (await postJournal(tx, cid, { date: when, memo: memo(g.livemode, note), source: SRC, sourceRef: ours?.id ?? t.id, lines }))?.id;
    }
    await tx.payTxn.update({ where: { companyId_extId: { companyId: cid, extId: t.id } }, data: { status, note, journalId } });
  });
}

/** 着金日になった振込を「現金預金／未収入金」にする。銀行明細を取り込むと、この仕訳とひも付く */
async function bookPayouts(cid: string, g: PayGateway, api: PayClient) {
  for (const row of await db.payTxn.findMany({ where: { companyId: cid, status: "PENDING", sourceId: { not: null } } })) {
    const po = await api.request<Payout>("GET", `/payouts/${encodeURIComponent(row.sourceId!)}`);
    const when = at(po.arrival_date);
    // 失敗した振込は、戻しの記録（payout_failure）と打ち消し合うように両方記帳する
    if (!(["failed", "canceled"].includes(po.status) || (po.status === "paid" && when <= new Date()))) continue;
    await db.$transaction(async (tx) => {
      await lockRow(tx, "PayTxn", row.id);
      if ((await tx.payTxn.findUniqueOrThrow({ where: { id: row.id } })).status !== "PENDING") return;
      const j = await postJournal(tx, cid, { date: when, memo: memo(g.livemode, "オンライン決済の売上の振込（Stripe）"), source: SRC, sourceRef: row.extId, lines: [dr(ACC.cash, -row.amount), cr(ACC.gateway, -row.amount), ...feeLines(row.fee, row.feeTax)] });
      await tx.payTxn.update({ where: { id: row.id }, data: { status: "POSTED", journalId: j?.id, note: po.status === "paid" ? "銀行への振込" : "銀行への振込（戻されました）" } });
    });
  }
}

/** 「要確認」の入出金を、選んだ勘定科目で仕訳する */
export async function postReview(cid: string, id: string, code: string, tax: { taxIncluded: boolean; taxRate: number }) {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "PayTxn", id);
    const t = await tx.payTxn.findFirst({ where: { id, companyId: cid } });
    if (!t || t.status !== "REVIEW") throw new OpError("この入出金はすでに処理済みです");
    if (code === ACC.gateway) throw new OpError("相手の勘定科目に「未収入金（オンライン決済）」は選べません");
    const acc = await tx.account.findFirst({ where: { companyId: cid, code } });
    if (!acc) throw new OpError("勘定科目を選んでください");
    const taxable = tax.taxIncluded && (acc.type === "REVENUE" || acc.type === "EXPENSE");
    const s = splitTax(Math.abs(t.amount), tax.taxRate), sign = Math.sign(t.amount), rate = taxable ? tax.taxRate : undefined;
    const vat = taxable ? s.tax * sign : 0;
    const g = await tx.payGateway.findUnique({ where: { companyId: cid } });
    const j = await postJournal(tx, cid, {
      date: t.at, memo: memo(g?.livemode ?? true, t.note ?? "オンライン決済"), source: SRC, sourceRef: t.extId,
      lines: [dr(ACC.gateway, t.amount), cr(code, t.amount - vat, rate), cr(acc.type === "REVENUE" ? ACC.taxReceived : ACC.taxPaid, vat, rate), ...feeLines(t.fee, t.feeTax)],
    });
    return tx.payTxn.update({ where: { id }, data: { status: "POSTED", journalId: j?.id, note: `${t.note ?? ""}（${acc.name}）` } });
  });
}

/* ───────── 自動確認 ───────── */

const running = new Map<string, Promise<void>>();
/** Stripe の状況を取り込む。同じ会社の確認が動いていれば、それが終わるのを待つ */
export function syncPayments(cid: string): Promise<void> {
  const now = running.get(cid);
  if (now) return now;
  const p = run(cid).finally(() => running.delete(cid));
  running.set(cid, p);
  return p;
}

async function run(cid: string) {
  const g = await needGateway(cid);
  const { api } = client();
  const start = new Date();
  try {
    await db.onlinePayment.deleteMany({ where: { companyId: cid, linkId: null, createdAt: { lt: new Date(start.getTime() - HOUR) } } });
    const rows = await db.onlinePayment.findMany({
      where: { companyId: cid, livemode: g.livemode, linkId: { not: null }, OR: [{ status: { in: ["OPEN", "WAITING"] } }, { status: "CLOSED", closedAt: { gte: addDays(start, -2) } }] },
    });
    for (const p of rows) {
      // レジの画面を閉じたまま残った支払いは、2時間で止める
      if (p.kind === "pos" && p.status === "OPEN" && start.getTime() - p.createdAt.getTime() > 2 * HOUR) await close(api, p);
      else await check(api, p);
    }
    await closeStale(cid);
    const from = Math.max(g.startAt.getTime(), g.lastSyncAt ? addDays(g.lastSyncAt, -3).getTime() : 0);
    const txns = await api.all<BalanceTxn>("/balance_transactions", { created: { gte: Math.floor(from / 1000) }, expand: ["data.source"] });
    const known = new Set((await db.payTxn.findMany({ where: { companyId: cid, extId: { in: txns.map((t) => t.id) } }, select: { extId: true } })).map((x) => x.extId));
    for (const t of txns.reverse()) if (!known.has(t.id)) await bookTxn(cid, g, t); // 古い順（支払い → 返金）
    await bookPayouts(cid, g, api);
    await db.payGateway.updateMany({ where: { id: g.id }, data: { lastSyncAt: start, lastError: null } });
  } catch (e) {
    if (e instanceof PayError || e instanceof OpError) await db.payGateway.updateMany({ where: { id: g.id }, data: { lastError: e.message } });
    throw e;
  }
}

export const payCompanies = async () => (await db.payGateway.findMany({ select: { companyId: true } })).map((g) => g.companyId);
