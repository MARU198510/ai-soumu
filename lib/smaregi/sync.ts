/**
 * スマレジ連携の同期処理
 *   1. 商品   AI総務 → スマレジ（新規登録・名前/価格/原価の変更）。同じ商品コードがあればひも付けるだけ
 *   2. 売上   スマレジ → AI総務（取引を「レジ売上」に取り込み、在庫を減らし、売上・原価を仕訳。取消も反映）
 *   3. 在庫   AI総務 → スマレジ（入荷・棚卸・倉庫移動・AI総務のレジなど、スマレジ以外での増減を差分で送る）
 * 顧客はスマレジ（店頭の会員）と AI総務（請求先の取引先）で役割が違うため同期しない。
 */
import { db } from "../db";
import { ACC, postJournal } from "../accounts";
import { adjustStock } from "../stock";
import { splitByRate, taxIncluded } from "../tax";
import { SmaregiClient, SmaregiError, smaregiConfig, type SmCategory, type SmProduct, type SmStock, type SmStore, type SmTransaction } from "./client";
import { exTax, mapTransaction, type MappedLine, num, productHash, productPayload, saleJournalLines, smDate, smTaxRate, splitRange, txKind, updateBody } from "./map";

export function client(fetchFn?: typeof fetch) {
  const c = smaregiConfig();
  if (!c) throw new SmaregiError("スマレジのキーが設定されていません。.env に SMAREGI_CONTRACT_ID・SMAREGI_CLIENT_ID・SMAREGI_CLIENT_SECRET を書いて、AI総務を起動し直してください。");
  return new SmaregiClient(c, fetchFn);
}

export async function getLink(companyId: string) {
  return db.smaregiLink.upsert({
    where: { companyId },
    create: { companyId, importFrom: startOfToday(), stockFrom: new Date() },
    update: {},
  });
}
function startOfToday() {
  const j = new Date(Date.now() + 9 * 3600e3);
  return new Date(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate()) - 9 * 3600e3);
}

/** 接続確認：店舗の一覧を取り、店舗と倉庫の対応表を更新（同名の倉庫があれば自動で対応づけ） */
export async function connect(companyId: string, c = client()) {
  const stores = await c.all<SmStore>("/stores", { fields: "storeId,storeCode,storeName" });
  const whs = await db.warehouse.findMany({ where: { companyId } });
  await getLink(companyId);
  for (const s of stores) {
    const same = whs.find((w) => w.name === s.storeName);
    await db.smaregiStore.upsert({
      where: { companyId_storeId: { companyId, storeId: String(s.storeId) } },
      create: { companyId, storeId: String(s.storeId), storeName: s.storeName, warehouseId: same?.id ?? (stores.length === 1 ? whs.find((w) => w.isDefault)?.id : undefined) },
      update: { storeName: s.storeName },
    });
  }
  return stores.length;
}

export async function categories(c = client()) {
  return c.all<SmCategory>("/categories", { fields: "categoryId,categoryName" });
}

/* ───────── 1. 商品 ───────── */

async function smProductsByCode(c: SmaregiClient) {
  const list = await c.all<SmProduct>("/products", { fields: "productId,productCode,productName,price,cost,taxDivision,reduceTaxId,stockControlDivision" });
  return { list, byCode: new Map(list.filter((p) => p.productCode).map((p) => [String(p.productCode), p])) };
}

export async function pushProducts(companyId: string, c = client()) {
  const link = await getLink(companyId);
  const prods = await db.product.findMany({ where: { companyId }, orderBy: { code: "asc" } });
  const r = { created: 0, linked: 0, updated: 0, errors: [] as string[] };
  let sm: Awaited<ReturnType<typeof smProductsByCode>> | null = null;
  for (const p of prods) {
    const body = productPayload(p, taxIncluded);
    const hash = productHash(body);
    try {
      if (!p.smaregiId) {
        sm ??= await smProductsByCode(c);
        const hit = sm.byCode.get(body.productCode);
        if (hit) {
          // すでにスマレジにある商品はひも付けるだけ（スマレジ側の登録内容は上書きしない）
          await db.product.update({ where: { id: p.id }, data: { smaregiId: String(hit.productId), smaregiHash: hash } });
          r.linked++;
          continue;
        }
        if (!link.categoryId) { r.errors.push(`「${p.name}」: スマレジの部門が未設定のため登録できません（連携の設定で部門を選んでください）`); continue; }
        const made = await c.request<SmProduct>("POST", "/products", { body: { ...body, categoryId: link.categoryId } });
        await db.product.update({ where: { id: p.id }, data: { smaregiId: String(made.productId), smaregiHash: hash } });
        r.created++;
      } else if (p.smaregiHash !== hash) {
        await c.request("PATCH", `/products/${encodeURIComponent(p.smaregiId)}`, { body: updateBody(body, p.smaregiHash) });
        await db.product.update({ where: { id: p.id }, data: { smaregiHash: hash } });
        r.updated++;
      }
    } catch (e) {
      r.errors.push(`「${p.name}」: ${(e as Error).message}`);
    }
  }
  return r;
}

/** スマレジの商品を AI総務に取り込む（商品コードでひも付け、ないものは新しく登録） */
export async function importProducts(companyId: string, c = client()) {
  const { list } = await smProductsByCode(c);
  const mine = await db.product.findMany({ where: { companyId } });
  const byCode = new Map(mine.map((p) => [p.code, p]));
  const bySm = new Map(mine.filter((p) => p.smaregiId).map((p) => [p.smaregiId!, p]));
  const r = { created: 0, linked: 0, skipped: 0 };
  for (const s of list) {
    const id = String(s.productId);
    if (bySm.has(id)) { r.skipped++; continue; }
    const code = (s.productCode || `SR${id}`).slice(0, 40);
    const taxRate = smTaxRate(s.reduceTaxId);
    const unitPrice = exTax(num(s.price), s.taxDivision, taxRate);
    const unitCost = Math.round(num(s.cost));
    const body = productPayload({ code, name: s.productName, unitPrice, unitCost, taxRate }, taxIncluded);
    const exist = byCode.get(code);
    if (exist) {
      if (exist.smaregiId) { r.skipped++; continue; }
      await db.product.update({ where: { id: exist.id }, data: { smaregiId: id, smaregiHash: productHash(productPayload(exist, taxIncluded)) } });
      r.linked++;
    } else {
      // スマレジ側の価格（税込）をそのまま保つため、送信済みの内容として記録しておく
      await db.product.create({ data: { companyId, code, name: s.productName, unitPrice, unitCost, taxRate, smaregiId: id, smaregiHash: productHash(body) } });
      r.created++;
    }
  }
  return r;
}

/* ───────── 2. 売上 ───────── */

export async function importSales(companyId: string, c = client(), now = new Date()) {
  const link = await getLink(companyId);
  const stores = await db.smaregiStore.findMany({ where: { companyId } });
  const whByStore = new Map(stores.filter((s) => s.warehouseId).map((s) => [s.storeId, s.warehouseId!]));
  const r = { imported: 0, cancelled: 0, skippedStore: 0, newProducts: 0, errors: [] as string[] };
  if (!whByStore.size) { r.errors.push("店舗と倉庫の対応が未設定のため、売上を取り込めません"); return r; }
  // 取消や修正も拾うため、前回の続きから少し重ねて「更新日時」で探す
  const from = new Date(Math.max(link.importFrom.getTime(), (link.txCursor?.getTime() ?? 0) - 10 * 60e3) );
  const txs: SmTransaction[] = [];
  for (const [a, b] of splitRange(from, now)) {
    const rows = await c.all<SmTransaction>("/transactions", { "upd_date_time-from": smDate(a), "upd_date_time-to": smDate(b), with_details: "all", sort: "updDateTime" }, 100);
    txs.push(...rows);
  }
  const prodCache = new Map<string, string>(); // スマレジ商品ID → AI総務の商品ID
  for (const t of txs.sort((x, y) => (x.updDateTime ?? "").localeCompare(y.updDateTime ?? ""))) {
    try {
      const kind = txKind(t);
      if (kind === "skip") continue;
      const existing = await db.posSale.findUnique({ where: { companyId_extId: { companyId, extId: String(t.transactionHeadId) } } });
      if (kind === "cancelled") {
        if (existing && !existing.voided) { await cancelImported(companyId, existing.id); r.cancelled++; }
        continue;
      }
      if (existing) continue; // 取り込み済み（金額の修正はスマレジ側で取消→再登録になる）
      if (new Date(t.transactionDateTime) < link.importFrom) continue;
      const wh = whByStore.get(String(t.storeId));
      if (!wh) { if (!link.txCursor || (t.updDateTime && new Date(t.updDateTime) > link.txCursor)) r.skippedStore++; continue; }
      const made = await importOne(companyId, wh, t, prodCache);
      r.imported++;
      r.newProducts += made.newProducts;
    } catch (e) {
      r.errors.push(`取引 ${t.transactionHeadId}: ${(e as Error).message}`);
    }
  }
  // エラーがあった取引は次回もう一度試すため、カーソルは進めすぎない
  if (!r.errors.length) await db.smaregiLink.update({ where: { companyId }, data: { txCursor: now } });
  return r;
}

async function resolveProduct(companyId: string, l: { smProductId: string | null; code: string | null; name: string; unitPrice: number; taxRate: number; smCost: number | null }, cache: Map<string, string>) {
  const key = l.smProductId ?? `code:${l.code}`;
  if (cache.has(key)) return { id: cache.get(key)!, created: false };
  let p = l.smProductId ? await db.product.findUnique({ where: { companyId_smaregiId: { companyId, smaregiId: l.smProductId } } }) : null;
  if (!p && l.code) {
    p = await db.product.findUnique({ where: { companyId_code: { companyId, code: l.code } } });
    if (p && l.smProductId && !p.smaregiId) p = await db.product.update({ where: { id: p.id }, data: { smaregiId: l.smProductId, smaregiHash: productHash(productPayload(p, taxIncluded)) } });
  }
  let created = false;
  if (!p && l.smProductId) {
    // AI総務にまだない商品はスマレジの内容で登録しておく
    const code = l.code || `SR${l.smProductId}`;
    const taxRate = l.taxRate === 8 ? 8 : 10;
    const unitPrice = exTax(l.unitPrice, "0", taxRate);
    const unitCost = Math.round(l.smCost ?? 0);
    p = await db.product.create({ data: { companyId, code, name: l.name, unitPrice, unitCost, taxRate, smaregiId: l.smProductId, smaregiHash: productHash(productPayload({ code, name: l.name, unitPrice, unitCost, taxRate }, taxIncluded)) } });
    created = true;
  }
  if (!p) return { id: null, created };
  cache.set(key, p.id);
  return { id: p.id, created };
}

async function importOne(companyId: string, warehouseId: string, t: SmTransaction, cache: Map<string, string>) {
  const m = mapTransaction(t);
  let newProducts = 0;
  const lines: (MappedLine & { productId: string | null })[] = [];
  for (const l of m.lines) {
    const p = await resolveProduct(companyId, l, cache);
    if (p.created) newProducts++;
    lines.push({ ...l, productId: p.id });
  }
  const prods = await db.product.findMany({ where: { id: { in: lines.flatMap((l) => (l.productId ? [l.productId] : [])) } } });
  await db.$transaction(async (tx) => {
    const sale = await tx.posSale.create({
      data: {
        companyId, number: m.number, warehouseId, soldAt: m.soldAt, cashier: m.cashier, method: m.method,
        subtotal: m.subtotal, tax: m.tax, total: m.total, received: m.received, change: m.change, source: "スマレジ", extId: m.extId,
        lines: { create: lines.map((l) => ({ productId: l.productId ?? "", name: l.name, qty: l.qty, unitPrice: l.unitPrice, unitCost: prods.find((p) => p.id === l.productId)?.unitCost ?? Math.round(l.smCost ?? 0), taxRate: l.taxRate })) },
      },
    });
    let cost = 0;
    for (const l of lines) {
      if (!l.productId) continue;
      const p = prods.find((x) => x.id === l.productId)!;
      cost += p.unitCost * l.qty;
      // スマレジ側の在庫はスマレジが減らしているので、AI総務の側だけ合わせる（送り返さない）
      await adjustStock(tx, { productId: l.productId, warehouseId, delta: -l.qty, kind: l.qty > 0 ? "レジ販売" : "レジ取消", memo: `スマレジ ${m.number}`, at: m.soldAt, allowNegative: true, fromSmaregi: true });
    }
    await postJournal(tx, companyId, { date: m.soldAt, memo: `スマレジ ${m.number}（${m.method}）`, source: "スマレジ", sourceRef: sale.id, lines: saleJournalLines(m, ACC, splitByRate(m.lines, m.total, m.tax)) });
    if (cost) {
      const c = Math.abs(cost);
      const lines2 = cost > 0 ? [{ code: ACC.cogs, debit: c }, { code: ACC.inventory, credit: c }] : [{ code: ACC.inventory, debit: c }, { code: ACC.cogs, credit: c }];
      await postJournal(tx, companyId, { date: m.soldAt, memo: `スマレジ ${m.number} 売上原価`, source: "スマレジ", sourceRef: sale.id, lines: lines2 });
    }
  });
  return { newProducts };
}

/** スマレジ側で取り消された取引：在庫を戻し、取り込み時の仕訳をすべて逆に切る */
async function cancelImported(companyId: string, saleId: string) {
  await db.$transaction(async (tx) => {
    const s = await tx.posSale.findFirstOrThrow({ where: { id: saleId, companyId }, include: { lines: true } });
    for (const l of s.lines) if (l.productId) await adjustStock(tx, { productId: l.productId, warehouseId: s.warehouseId, delta: l.qty, kind: "レジ取消", memo: `スマレジ ${s.number} 取消`, allowNegative: true, fromSmaregi: true });
    const entries = await tx.journalEntry.findMany({ where: { companyId, source: "スマレジ", sourceRef: s.id }, include: { lines: { include: { account: true } } } });
    const now = new Date();
    for (const e of entries)
      await postJournal(tx, companyId, { date: now, memo: `${e.memo} 取消`, source: "スマレジ", sourceRef: s.id, lines: e.lines.map((l) => ({ code: l.account.code, debit: l.credit, credit: l.debit, taxRate: l.taxRate })) });
    await tx.posSale.update({ where: { id: s.id }, data: { voided: true } });
  });
}

/* ───────── 3. 在庫 ───────── */

export async function pushStock(companyId: string, c = client()) {
  const link = await getLink(companyId);
  const stores = await db.smaregiStore.findMany({ where: { companyId, warehouseId: { not: null } } });
  const r = { sent: 0, waiting: 0, errors: [] as string[] };
  for (const st of stores) {
    const moves = await db.stockMovement.findMany({
      where: { warehouseId: st.warehouseId!, fromSmaregi: false, smaregiPushedAt: null, createdAt: { gte: link.stockFrom }, product: { companyId } },
      include: { product: true },
    });
    const byProd = new Map<string, { smId: string | null; name: string; delta: number; ids: string[] }>();
    for (const mv of moves) {
      const g = byProd.get(mv.productId) ?? { smId: mv.product.smaregiId, name: mv.product.name, delta: 0, ids: [] };
      g.delta += mv.qty;
      g.ids.push(mv.id);
      byProd.set(mv.productId, g);
    }
    for (const g of byProd.values()) {
      if (!g.smId) { r.waiting++; continue; } // スマレジにまだない商品（商品を送ったあとに反映）
      try {
        if (g.delta !== 0) await c.request("POST", `/stock/${encodeURIComponent(g.smId)}/add`, { body: { storeId: st.storeId, stockAmount: String(g.delta), stockHistory: { memo: "AI総務から反映" } } });
        await db.stockMovement.updateMany({ where: { id: { in: g.ids } }, data: { smaregiPushedAt: new Date() } });
        if (g.delta !== 0) r.sent++;
      } catch (e) {
        r.errors.push(`「${g.name}」（${st.storeName}）: ${(e as Error).message}`);
      }
    }
  }
  return r;
}

/** 在庫の比較（AI総務の倉庫 と スマレジの店舗） */
export async function compareStock(companyId: string, storeId: string, c = client(), opts: { importFirst?: boolean } = {}) {
  // スマレジで売れたのに未取り込みの会計があると数がずれて見えるので、先に売上を取り込む
  if (opts.importFirst && (await getLink(companyId)).importSales) await importSales(companyId, c);
  const st = await db.smaregiStore.findUnique({ where: { companyId_storeId: { companyId, storeId } } });
  if (!st?.warehouseId) throw new SmaregiError("この店舗に対応する倉庫が設定されていません");
  const [sm, prods] = await Promise.all([
    c.all<SmStock>("/stock", { store_id: storeId, fields: "productId,storeId,stockAmount" }),
    db.product.findMany({ where: { companyId, smaregiId: { not: null } }, include: { levels: { where: { warehouseId: st.warehouseId } } }, orderBy: { code: "asc" } }),
  ]);
  const smBy = new Map(sm.map((x) => [String(x.productId), Math.round(num(x.stockAmount))]));
  return { store: st, rows: prods.map((p) => ({ id: p.id, code: p.code, name: p.name, unitCost: p.unitCost, smaregiId: p.smaregiId!, ours: p.levels[0]?.qty ?? 0, theirs: smBy.get(p.smaregiId!) ?? 0 })) };
}

/** 在庫を合わせる。to="smaregi" は AI総務の数をスマレジへ、to="ours" はスマレジの数を AI総務へ */
export async function alignStock(companyId: string, storeId: string, to: "smaregi" | "ours", c = client()) {
  const { store, rows } = await compareStock(companyId, storeId, c, { importFirst: true });
  const diff = rows.filter((r) => r.ours !== r.theirs);
  const r = { changed: 0, errors: [] as string[] };
  for (const d of diff) {
    try {
      if (to === "smaregi") {
        await c.request("POST", `/stock/${encodeURIComponent(d.smaregiId)}/add`, { body: { storeId, stockAmount: String(d.ours - d.theirs), stockHistory: { memo: "AI総務の在庫に合わせる" } } });
      } else {
        await db.$transaction(async (tx) => {
          const delta = d.theirs - d.ours;
          await adjustStock(tx, { productId: d.id, warehouseId: store.warehouseId!, delta, kind: "棚卸調整", memo: "スマレジの在庫に合わせる", allowNegative: true, fromSmaregi: true });
          // 棚卸と同じ考え方で仕訳：不足は「棚卸減耗損／商品」、超過は「商品／雑収入」
          const amt = Math.abs(delta) * d.unitCost;
          if (amt) await postJournal(tx, companyId, { date: new Date(), memo: `スマレジの在庫に合わせる「${d.name}」${delta > 0 ? "+" : ""}${delta}`, source: "棚卸", lines: delta < 0 ? [{ code: ACC.shrinkage, debit: amt }, { code: ACC.inventory, credit: amt }] : [{ code: ACC.inventory, debit: amt }, { code: ACC.otherIncome, credit: amt }] });
        });
      }
      r.changed++;
    } catch (e) {
      r.errors.push(`「${d.name}」: ${(e as Error).message}`);
    }
  }
  return r;
}

/* ───────── まとめて同期 ───────── */

let running: Promise<unknown> | null = null;

export async function syncAll(companyId: string, opts: { fetchFn?: typeof fetch; now?: Date } = {}) {
  if (running) throw new SmaregiError("いま同期中です。少し待ってからもう一度お試しください。");
  const job = (async () => {
    const c = client(opts.fetchFn);
    const link = await getLink(companyId);
    const parts: string[] = [];
    const errors: string[] = [];
    try {
      if (link.pushProducts) {
        const p = await pushProducts(companyId, c);
        parts.push(`商品 登録${p.created}・ひも付け${p.linked}・更新${p.updated}`);
        errors.push(...p.errors);
      }
      if (link.importSales) {
        const s = await importSales(companyId, c, opts.now);
        parts.push(`売上 取込${s.imported}件・取消${s.cancelled}件${s.newProducts ? `（新しい商品${s.newProducts}件を登録）` : ""}${s.skippedStore ? `・対応する倉庫がない店舗の取引${s.skippedStore}件は対象外` : ""}`);
        errors.push(...s.errors);
      }
      if (link.pushStock) {
        const k = await pushStock(companyId, c);
        parts.push(`在庫 反映${k.sent}品目${k.waiting ? `（スマレジ未登録の商品${k.waiting}品目は保留）` : ""}`);
        errors.push(...k.errors);
      }
    } catch (e) {
      errors.push((e as Error).message);
    }
    const ok = errors.length === 0;
    const summary = (parts.join(" / ") || "同期できませんでした") + (ok ? "" : `（エラー${errors.length}件）`);
    await db.smaregiSyncLog.create({ data: { companyId, ok, summary, detail: errors.slice(0, 30).join("\n") || null } });
    await db.smaregiLink.update({ where: { companyId }, data: { lastSyncAt: new Date() } });
    return { ok, summary, errors };
  })();
  running = job;
  try {
    return await job;
  } finally {
    running = null;
  }
}

/** 自動同期の対象（連携を設定済みの会社） */
export async function linkedCompanies() {
  return (await db.smaregiLink.findMany({ select: { companyId: true } })).map((l) => l.companyId);
}
