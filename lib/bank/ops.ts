import "server-only";
import { db, lockRow, type Tx } from "../db";
import { ACC, postJournal } from "../accounts";
import { OpError } from "../errors";
import { keywordOf, norm, splitTax, suggest, type CashJournal, type OpenInvoice, type Rule, type Suggestion } from "./match";
import type { ParsedFile, ParsedTxn } from "./parse";
import { matchCardPayment } from "../card/match";
import { openBills } from "../card/ops";

export const SRC = "銀行明細";

/** 明細を取り込む（同じ明細は二重に入らない） */
export async function importTxns(cid: string, accountId: string, txns: ParsedTxn[], closing?: { balance: number | null | undefined; at?: Date }) {
  const acc = await db.bankAccount.findFirst({ where: { id: accountId, companyId: cid } });
  if (!acc) throw new OpError("口座が見つかりません");
  const r = await db.bankTxn.createMany({
    data: txns.map((t) => ({ companyId: cid, accountId, date: t.date, amount: t.amount, description: t.description.slice(0, 300), balance: t.balance, dedupeKey: t.key })),
    skipDuplicates: true,
  });
  const last = txns.reduce<Date | null>((a, t) => (!a || t.date > a ? t.date : a), null);
  if (closing?.balance !== null && closing?.balance !== undefined) {
    const at = closing.at ?? last ?? new Date();
    if (!acc.balanceAt || at >= acc.balanceAt) await db.bankAccount.update({ where: { id: acc.id }, data: { balance: closing.balance, balanceAt: at } });
  }
  return { added: r.count, dup: txns.length - r.count };
}

/** ファイルの口座情報が空欄なら補う */
export async function fillAccountInfo(cid: string, accountId: string, p: ParsedFile) {
  const acc = await db.bankAccount.findFirst({ where: { id: accountId, companyId: cid } });
  if (!acc) return;
  if (acc.number && p.number && acc.number.replace(/^0+/, "") !== p.number.replace(/^0+/, "")) throw new OpError(`ファイルの口座番号（${p.number}）が、選んだ口座（${acc.number}）と違います`);
  await db.bankAccount.update({
    where: { id: acc.id },
    data: { bankName: acc.bankName || p.bankName || null, branchName: acc.branchName || p.branchName || null, kind: acc.kind || p.kind || null, number: acc.number || p.number || null },
  });
}

export async function loadContext(cid: string) {
  const since = new Date(Date.now() - 400 * 86400_000);
  const [invoices, cashLines, used, rules, suppliers] = await Promise.all([
    db.invoice.findMany({ where: { companyId: cid, status: { in: ["ISSUED", "PARTIAL"] } }, include: { customer: { select: { id: true, name: true, payerName: true } } } }),
    db.journalLine.findMany({
      where: { account: { companyId: cid, code: ACC.cash }, entry: { companyId: cid, date: { gte: since }, source: { not: SRC } } },
      select: { debit: true, credit: true, entry: { select: { id: true, date: true, memo: true } } },
    }),
    db.bankTxn.findMany({ where: { companyId: cid, journalId: { not: null } }, select: { journalId: true } }),
    db.bankRule.findMany({ where: { companyId: cid }, orderBy: [{ hits: "desc" }] }),
    db.supplier.findMany({ where: { companyId: cid }, select: { name: true, payeeName: true } }),
  ]);
  const byEntry = new Map<string, CashJournal>();
  for (const l of cashLines) {
    const j = byEntry.get(l.entry.id) ?? { id: l.entry.id, date: l.entry.date, memo: l.entry.memo, amount: 0 };
    j.amount += l.debit - l.credit;
    byEntry.set(l.entry.id, j);
  }
  const usedJ = new Set(used.map((u) => u.journalId!));
  return {
    invoices: invoices.map<OpenInvoice>((i) => ({ id: i.id, number: i.number, customerId: i.customer.id, customerName: i.customer.name, payerName: i.customer.payerName, rest: i.total - i.paid, dueDate: i.dueDate })),
    journals: [...byEntry.values()].filter((j) => j.amount !== 0 && !usedJ.has(j.id)),
    rules: rules.map<Rule>((r) => ({ id: r.id, keyword: r.keyword, direction: r.direction as "in" | "out", accountCode: r.accountCode, taxIncluded: r.taxIncluded, taxRate: r.taxRate })),
    suppliers,
  };
}

/** 未処理の明細ごとの提案。同じ請求書・仕訳を2つの明細に「確実」とは出さない */
export async function suggestionsFor(cid: string, txns: { id: string; date: Date; amount: number; description: string }[]) {
  const [ctx, bills] = await Promise.all([loadContext(cid), openBills(cid)]);
  const usedBills = new Set<string>();
  const billKey = (b: { cardId: string; payDate: Date | null }) => `${b.cardId}|${b.payDate?.getTime() ?? ""}`;
  const usedInvoiceIds = new Set<string>(), usedJournalIds = new Set<string>();
  const out = new Map<string, Suggestion[]>();
  for (const t of [...txns].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    let s = suggest(t, { ...ctx, usedInvoiceIds, usedJournalIds });
    // クレジットカードの引落し（取り込んだカード明細の請求額と照合）
    const cards = matchCardPayment(t, bills.filter((b) => !usedBills.has(billKey(b)))).map<Suggestion>((m) => ({ kind: "card", ...m }));
    if (cards.length) s = [...cards, ...s.filter((x) => !(x.kind === "account" && x.accountCode === ACC.accrued && !x.ruleId))].sort((a, b) => Number(b.sure) - Number(a.sure));
    const top = s[0];
    if (top?.sure && top.kind === "card") usedBills.add(billKey(top));
    if (top?.sure && top.kind === "invoice") usedInvoiceIds.add(top.invoiceId);
    if (top?.sure && top.kind === "journal") usedJournalIds.add(top.journalId);
    out.set(t.id, s);
  }
  return out;
}

async function openTxn(tx: Tx, cid: string, id: string) {
  await lockRow(tx, "BankTxn", id);
  const t = await tx.bankTxn.findFirst({ where: { id, companyId: cid }, include: { account: { select: { name: true } } } });
  if (!t) throw new OpError("明細が見つかりません");
  if (t.status !== "NEW") throw new OpError("この明細はすでに処理済みです");
  return t;
}

/** 振込名義（「振込」などの前置きを除いたもの） */
export function payerOf(description: string) {
  return description.replace(/^(ﾌﾘｺﾐｼｷﾝ|ﾌﾘｺﾐ|フリコミ|振込入金|振込)\s*/u, "").replace(/^(ｶ\)|ﾕ\)|ﾄﾞ\)|カ\)|ユ\)|ド\))\s*/u, "").trim().slice(0, 48);
}

/** 入金を請求書に消込む（振込手数料を差し引かれた分は支払手数料に） */
export async function applyInvoice(cid: string, txnId: string, invoiceId: string, opts: { fee?: number; rememberPayer?: boolean } = {}) {
  return db.$transaction(async (tx) => {
    const t = await openTxn(tx, cid, txnId);
    if (t.amount <= 0) throw new OpError("出金は請求書に消込めません");
    await lockRow(tx, "Invoice", invoiceId);
    const inv = await tx.invoice.findFirst({ where: { id: invoiceId, companyId: cid }, include: { customer: true } });
    if (!inv) throw new OpError("請求書が見つかりません");
    if (inv.status !== "ISSUED" && inv.status !== "PARTIAL") throw new OpError("発行済みで入金待ちの請求書だけ消込めます");
    const fee = Math.max(0, Math.round(opts.fee ?? 0));
    const rest = inv.total - inv.paid;
    const applied = t.amount + fee;
    if (applied > rest) throw new OpError(`入金額${fee ? "（手数料を含む）" : ""}が残額（${rest.toLocaleString()}円）を超えています`);
    if (fee > 1000) throw new OpError("振込手数料は1,000円以下にしてください");
    await tx.payment.create({ data: { invoiceId: inv.id, amount: applied, paidOn: t.date } });
    const f = splitTax(fee);
    const j = await postJournal(tx, cid, {
      date: t.date, memo: `${inv.number} 入金消込（${t.account.name}）${fee ? ` 振込手数料${fee}円差引` : ""}`, source: SRC, sourceRef: t.id,
      lines: [{ code: ACC.cash, debit: t.amount }, { code: ACC.fee, debit: f.net }, { code: ACC.taxPaid, debit: f.tax }, { code: ACC.ar, credit: applied }],
    });
    const paid = inv.paid + applied;
    await tx.invoice.update({ where: { id: inv.id }, data: { paid, status: paid >= inv.total ? "PAID" : "PARTIAL" } });
    await tx.bankTxn.update({ where: { id: t.id }, data: { status: "MATCHED", invoiceId: inv.id, journalId: j?.id ?? null, note: `${inv.number}（${inv.customer.name}）に消込${fee ? `・手数料${fee}円` : ""}` } });
    if (opts.rememberPayer && !inv.customer.payerName) {
      const p = payerOf(t.description);
      if (norm(p).length >= 2) await tx.customer.update({ where: { id: inv.customer.id }, data: { payerName: p } });
    }
    return inv;
  });
}

/** 明細から仕訳を作る（入金：現金預金／相手科目、出金：相手科目／現金預金） */
export async function applyAccount(cid: string, txnId: string, code: string, opts: { taxIncluded?: boolean; taxRate?: number; memo?: string; remember?: boolean } = {}) {
  return db.$transaction(async (tx) => {
    const t = await openTxn(tx, cid, txnId);
    if (code === ACC.cash) throw new OpError("相手の勘定科目に「現金預金」は選べません。口座間の移動は「仕訳しない」にしてください");
    const acc = await tx.account.findFirst({ where: { companyId: cid, code } });
    if (!acc) throw new OpError("勘定科目を選んでください");
    const amt = Math.abs(t.amount);
    const taxable = !!opts.taxIncluded && (acc.type === "EXPENSE" || acc.type === "REVENUE" || acc.type === "ASSET");
    const { net, tax } = taxable ? splitTax(amt, opts.taxRate) : { net: amt, tax: 0 };
    const rate = taxable ? opts.taxRate ?? 10 : null;
    const memo = (opts.memo?.trim() || t.description).slice(0, 120);
    const lines = t.amount > 0
      ? [{ code: ACC.cash, debit: amt }, { code, credit: net, taxRate: rate }, { code: ACC.taxReceived, credit: tax, taxRate: rate }]
      : [{ code, debit: net, taxRate: rate }, { code: ACC.taxPaid, debit: tax, taxRate: rate }, { code: ACC.cash, credit: amt }];
    const j = await postJournal(tx, cid, { date: t.date, memo: `${memo}（${t.account.name}）`, source: SRC, sourceRef: t.id, lines });
    await tx.bankTxn.update({ where: { id: t.id }, data: { status: "POSTED", journalId: j?.id ?? null, note: `${acc.name}${tax ? `（消費税${rate}% ${tax.toLocaleString()}円）` : ""}で仕訳` } });
    if (opts.remember) {
      const keyword = keywordOf(t.description);
      if (keyword.length >= 2) {
        const direction = t.amount > 0 ? "in" : "out";
        await tx.bankRule.upsert({
          where: { companyId_keyword_direction: { companyId: cid, keyword, direction } },
          create: { companyId: cid, keyword, direction, accountCode: code, taxIncluded: taxable, taxRate: rate ?? 10, hits: 1 },
          update: { accountCode: code, taxIncluded: taxable, taxRate: rate ?? 10, hits: { increment: 1 } },
        });
      }
    }
  });
}

/** すでに帳簿にある仕訳（給与・賞与・手入力の入金など）とひも付ける */
export async function applyJournal(cid: string, txnId: string, journalId: string) {
  return db.$transaction(async (tx) => {
    const t = await openTxn(tx, cid, txnId);
    const e = await tx.journalEntry.findFirst({ where: { id: journalId, companyId: cid }, include: { lines: { include: { account: true } } } });
    if (!e) throw new OpError("仕訳が見つかりません");
    const cash = e.lines.filter((l) => l.account.code === ACC.cash).reduce((a, l) => a + l.debit - l.credit, 0);
    if (cash !== t.amount) throw new OpError("仕訳の現金預金の金額が明細と一致しません");
    if (await tx.bankTxn.findFirst({ where: { companyId: cid, journalId } })) throw new OpError("この仕訳は別の明細とひも付け済みです");
    await tx.bankTxn.update({ where: { id: t.id }, data: { status: "LINKED", journalId, note: `記帳済みの「${e.memo}」とひも付け` } });
  });
}

export async function ignoreTxn(cid: string, txnId: string, note?: string) {
  await db.$transaction(async (tx) => {
    const t = await openTxn(tx, cid, txnId);
    await tx.bankTxn.update({ where: { id: t.id }, data: { status: "IGNORED", note: note?.trim() || "仕訳しない" } });
  });
}

/** 処理を取り消して未処理に戻す */
export async function undoTxn(cid: string, txnId: string) {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "BankTxn", txnId);
    const t = await tx.bankTxn.findFirst({ where: { id: txnId, companyId: cid } });
    if (!t) throw new OpError("明細が見つかりません");
    if (t.status === "MATCHED" && t.invoiceId) {
      await lockRow(tx, "Invoice", t.invoiceId);
      const e = t.journalId ? await tx.journalEntry.findFirst({ where: { id: t.journalId, companyId: cid }, include: { lines: { include: { account: true } } } }) : null;
      const applied = e ? e.lines.filter((l) => l.account.code === ACC.ar).reduce((a, l) => a + l.credit, 0) : t.amount;
      const inv = await tx.invoice.findFirst({ where: { id: t.invoiceId, companyId: cid } });
      if (inv) {
        const pay = await tx.payment.findFirst({ where: { invoiceId: inv.id, amount: applied, paidOn: t.date }, orderBy: { createdAt: "desc" } });
        if (pay) await tx.payment.delete({ where: { id: pay.id } });
        const paid = Math.max(0, inv.paid - applied);
        await tx.invoice.update({ where: { id: inv.id }, data: { paid, status: paid === 0 ? "ISSUED" : "PARTIAL" } });
      }
      if (e) await tx.journalEntry.delete({ where: { id: e.id } });
    } else if (t.status === "POSTED" && t.journalId) {
      await tx.journalEntry.deleteMany({ where: { id: t.journalId, companyId: cid, source: SRC } });
    }
    await tx.cardTxn.updateMany({ where: { companyId: cid, settledBy: t.id }, data: { settledBy: null } });
    await tx.bankTxn.update({ where: { id: t.id }, data: { status: "NEW", invoiceId: null, journalId: null, note: null } });
  });
}

/** カード代金の引落し：未払金／現金預金。照合したカード明細を「引落し済み」にする */
export async function applyCardPayment(cid: string, txnId: string, cardId: string, payDate: Date | null | "upto") {
  return db.$transaction(async (tx) => {
    const t = await openTxn(tx, cid, txnId);
    if (t.amount >= 0) throw new OpError("入金はカードの引落しにできません");
    const card = await tx.cardAccount.findFirst({ where: { id: cardId, companyId: cid } });
    if (!card) throw new OpError("カードが見つかりません");
    // "upto"：手で選んだとき。引落日がこの明細の10日後までの、まだ引落しを確認していない明細をまとめる
    const where = payDate === "upto"
      ? { companyId: cid, cardId, settledBy: null, OR: [{ payDate: null }, { payDate: { lte: new Date(t.date.getTime() + 10 * 86400_000) } }] }
      : { companyId: cid, cardId, settledBy: null, payDate };
    const sum = await tx.cardTxn.aggregate({ where, _sum: { payAmount: true }, _count: true });
    const amt = -t.amount;
    const j = await postJournal(tx, cid, { date: t.date, memo: `${card.name} カード代金の引落し（${t.account.name}）`, source: SRC, sourceRef: t.id, lines: [{ code: ACC.accrued, debit: amt }, { code: ACC.cash, credit: amt }] });
    await tx.cardTxn.updateMany({ where, data: { settledBy: t.id } });
    const total = sum._sum.payAmount ?? 0;
    const diff = amt - total;
    await tx.bankTxn.update({ where: { id: t.id }, data: { status: "POSTED", journalId: j?.id ?? null, note: `${card.name} の引落し（カード明細 ${sum._count} 件${diff ? `・明細の合計との差 ${diff.toLocaleString()}円` : "・金額一致"}）で仕訳` } });
  });
}

/** 「確実」な提案をまとめて処理する */
export async function applySure(cid: string) {
  const txns = await db.bankTxn.findMany({ where: { companyId: cid, status: "NEW" }, orderBy: { date: "asc" }, take: 500 });
  const sug = await suggestionsFor(cid, txns);
  let n = 0;
  const errors: string[] = [];
  for (const t of txns) {
    const s = sug.get(t.id)?.[0];
    if (!s?.sure) continue;
    try {
      if (s.kind === "invoice") await applyInvoice(cid, t.id, s.invoiceId, { fee: s.fee });
      else if (s.kind === "journal") await applyJournal(cid, t.id, s.journalId);
      else if (s.kind === "card") await applyCardPayment(cid, t.id, s.cardId, s.payDate);
      else if (s.kind === "account") await applyAccount(cid, t.id, s.accountCode, { taxIncluded: s.taxIncluded, taxRate: s.taxRate, remember: !!s.ruleId });
      else continue;
      n++;
    } catch (e) {
      if (e instanceof OpError) errors.push(`${t.description}: ${e.message}`);
      else throw e;
    }
  }
  return { n, errors };
}

/** 銀行残高の合計（資金繰り予測で使う） */
export async function bankBalance(cid: string) {
  const [accs, pending] = await Promise.all([
    db.bankAccount.findMany({ where: { companyId: cid, archived: false, balance: { not: null } }, select: { name: true, balance: true, balanceAt: true } }),
    db.bankTxn.groupBy({ by: ["status"], where: { companyId: cid, status: "NEW" }, _count: true, _sum: { amount: true } }),
  ]);
  if (!accs.length) return null;
  const total = accs.reduce((a, x) => a + (x.balance ?? 0), 0);
  const at = accs.reduce<Date | null>((a, x) => (x.balanceAt && (!a || x.balanceAt < a) ? x.balanceAt : a), null);
  return { total, at, accounts: accs, pendingCount: pending[0]?._count ?? 0, pendingSum: pending[0]?._sum.amount ?? 0 };
}
