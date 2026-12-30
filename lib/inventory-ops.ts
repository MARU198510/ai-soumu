import { db, lockRow, type Tx } from "./db";
import { ACC, postJournal } from "./accounts";
import { MAX_YEN, OpError } from "./errors";
import { adjustStock, defaultWarehouse, movingAverage } from "./stock";
import { addDays } from "./format";
import { posTotals, saleRate, splitByRate, taxIncluded, taxOnNet } from "./tax";
export { posTotals, taxIncluded };

async function nextSeq(tx: Tx, companyId: string, kind: "po" | "pos") {
  const c = await tx.company.update({ where: { id: companyId }, data: kind === "po" ? { poSeq: { increment: 1 } } : { posSeq: { increment: 1 } } });
  return kind === "po" ? c.poPrefix + String(c.poSeq).padStart(5, "0") : "R-" + String(c.posSeq).padStart(6, "0");
}

/* ───────── 発注 ───────── */

export async function createPurchaseOrder(companyId: string, input: { supplierId: string; warehouseId: string; date: Date; memo?: string; lines: { productId: string; qty: number; unitCost?: number }[] }) {
  return db.$transaction(async (tx) => {
    const sup = await tx.supplier.findFirst({ where: { id: input.supplierId, companyId } });
    if (!sup) throw new OpError("仕入先を選んでください");
    const wh = await tx.warehouse.findFirst({ where: { id: input.warehouseId, companyId } });
    if (!wh) throw new OpError("納品先の倉庫を選んでください");
    const lines = input.lines.filter((l) => l.productId);
    if (!lines.length) throw new OpError("商品を1行以上入力してください");
    const prods = await tx.product.findMany({ where: { companyId, id: { in: lines.map((l) => l.productId) } } });
    const total = taxOnNet(lines.map((l) => { const p = prods.find((x) => x.id === l.productId); return { amount: (l.qty || 0) * (l.unitCost && l.unitCost > 0 ? l.unitCost : p?.unitCost ?? 0), taxRate: p?.taxRate ?? 10 }; })).total;
    if (total > MAX_YEN) throw new OpError("金額が大きすぎます。数量と単価を確認してください");
    const number = await nextSeq(tx, companyId, "po");
    return tx.purchaseOrder.create({
      data: {
        companyId, number, supplierId: sup.id, warehouseId: wh.id, orderDate: input.date, expectedDate: addDays(input.date, sup.leadDays), memo: input.memo,
        lines: {
          create: lines.map((l) => {
            const p = prods.find((x) => x.id === l.productId);
            if (!p) throw new OpError("商品が見つかりません");
            if (!(l.qty > 0)) throw new OpError("数量は1以上にしてください");
            const unitCost = l.unitCost && l.unitCost > 0 ? l.unitCost : p.unitCost;
            return { productId: p.id, description: p.name, qty: l.qty, unitCost, taxRate: p.taxRate };
          }),
        },
      },
    });
  });
}

/** 在庫が発注の目安を下回った商品から、仕入先ごとに発注書の下書きを作る */
export async function draftReorders(companyId: string) {
  const prods = await db.product.findMany({ where: { companyId, supplierId: { not: null } } });
  const low = prods.filter((p) => p.stock <= p.reorderAt);
  const open = await db.purchaseLine.findMany({ where: { po: { companyId, status: { in: ["DRAFT", "ORDERED", "PARTIAL"] } } } });
  const pending = new Set(open.map((l) => l.productId));
  const targets = low.filter((p) => !pending.has(p.id));
  const bySup = new Map<string, typeof targets>();
  for (const p of targets) bySup.set(p.supplierId!, [...(bySup.get(p.supplierId!) ?? []), p]);
  const wh = await db.$transaction((tx) => defaultWarehouse(tx, companyId));
  const made = [];
  for (const [supplierId, ps] of bySup)
    made.push(await createPurchaseOrder(companyId, { supplierId, warehouseId: wh.id, date: new Date(), memo: "在庫不足から自動作成", lines: ps.map((p) => ({ productId: p.id, qty: Math.max(p.reorderAt * 2 - p.stock, 1) })) }));
  return { made, skipped: low.length - targets.length, noSupplier: (await db.product.findMany({ where: { companyId, supplierId: null } })).filter((p) => p.stock <= p.reorderAt).length };
}

export async function placePurchaseOrder(companyId: string, poId: string) {
  const r = await db.purchaseOrder.updateMany({ where: { id: poId, companyId, status: "DRAFT" }, data: { status: "ORDERED", orderDate: new Date() } });
  if (!r.count) throw new OpError("下書きの発注書だけ発注できます");
}

export async function cancelPurchaseOrder(companyId: string, poId: string) {
  const r = await db.purchaseOrder.updateMany({ where: { id: poId, companyId, status: { in: ["DRAFT", "ORDERED"] } }, data: { status: "CANCELLED" } });
  if (!r.count) throw new OpError("入荷前の発注書だけ取り消せます");
}

/** 受領：在庫加算、移動平均で原価更新、商品・仮払消費税／買掛金 */
export async function receivePurchaseOrder(companyId: string, poId: string, qtys: Record<string, number>, date = new Date()) {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "PurchaseOrder", poId);
    const po = await tx.purchaseOrder.findFirst({ where: { id: poId, companyId }, include: { lines: true } });
    if (!po) throw new OpError("発注書が見つかりません");
    if (po.status !== "ORDERED" && po.status !== "PARTIAL") throw new OpError("発注済みの発注書だけ受け取れます");
    const got: { amount: number; taxRate: number }[] = [];
    for (const l of po.lines) {
      const q = qtys[l.id] ?? 0;
      if (q < 0 || !Number.isInteger(q)) throw new OpError("受け取った数は0以上の整数にしてください");
      if (q > l.qty - l.receivedQty) throw new OpError(`「${l.description}」は残り ${l.qty - l.receivedQty} 個までです`);
      if (!q) continue;
      const p = await tx.product.findUniqueOrThrow({ where: { id: l.productId } });
      await tx.product.update({ where: { id: p.id }, data: { unitCost: movingAverage(p.stock, p.unitCost, q, l.unitCost) } });
      await adjustStock(tx, { productId: p.id, warehouseId: po.warehouseId, delta: q, kind: "入庫", memo: `発注 ${po.number}` });
      await tx.purchaseLine.update({ where: { id: l.id }, data: { receivedQty: { increment: q } } });
      got.push({ amount: q * l.unitCost, taxRate: l.taxRate });
    }
    const t = taxOnNet(got);
    if (!got.length) throw new OpError("受け取った数を入力してください");
    const supplier = await tx.supplier.findUniqueOrThrow({ where: { id: po.supplierId }, select: { name: true } });
    await postJournal(tx, companyId, {
      date, memo: `${po.number} 仕入（${supplier.name}）`, source: "発注", sourceRef: po.id,
      lines: [...t.byRate.flatMap((r) => [{ code: ACC.inventory, debit: r.amount, taxRate: r.rate }, { code: ACC.taxPaid, debit: r.tax, taxRate: r.rate }]), { code: ACC.ap, credit: t.total }],
    });
    const after = await tx.purchaseLine.findMany({ where: { poId: po.id } });
    const done = after.every((l) => l.receivedQty >= l.qty);
    return tx.purchaseOrder.update({ where: { id: po.id }, data: { status: done ? "RECEIVED" : "PARTIAL", receivedAmount: { increment: t.total } } });
  });
}

/** 仕入先への支払：買掛金／現金預金 */
export async function payPurchaseOrder(companyId: string, poId: string, date = new Date()) {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "PurchaseOrder", poId);
    const po = await tx.purchaseOrder.findFirst({ where: { id: poId, companyId } });
    if (!po) throw new OpError("発注書が見つかりません");
    const due = po.receivedAmount - po.paidAmount;
    if (due <= 0) throw new OpError("支払う残高がありません");
    await postJournal(tx, companyId, { date, memo: `${po.number} 仕入代金の支払`, source: "支払", sourceRef: po.id, lines: [{ code: ACC.ap, debit: due }, { code: ACC.cash, credit: due }] });
    return tx.purchaseOrder.update({ where: { id: po.id }, data: { paidAmount: po.receivedAmount } });
  });
}

/* ───────── 倉庫間移動 ───────── */

export async function transferStock(companyId: string, a: { productId: string; from: string; to: string; qty: number }) {
  if (a.from === a.to) throw new OpError("移動元と移動先が同じです");
  if (!(a.qty > 0)) throw new OpError("数量は1以上にしてください");
  return db.$transaction(async (tx) => {
    const [p, f, t] = await Promise.all([
      tx.product.findFirst({ where: { id: a.productId, companyId } }),
      tx.warehouse.findFirst({ where: { id: a.from, companyId } }),
      tx.warehouse.findFirst({ where: { id: a.to, companyId } }),
    ]);
    if (!p || !f || !t) throw new OpError("商品または倉庫が見つかりません");
    await adjustStock(tx, { productId: p.id, warehouseId: f.id, delta: -a.qty, kind: "移動（出）", memo: `→ ${t.name}` });
    await adjustStock(tx, { productId: p.id, warehouseId: t.id, delta: a.qty, kind: "移動（入）", memo: `← ${f.name}` });
    return { product: p, from: f, to: t };
  });
}

/* ───────── 棚卸 ───────── */

/** 実地の数を登録し、差異を在庫に反映して仕訳（不足：棚卸減耗損／商品、超過：商品／雑収入） */
export async function postStockCount(companyId: string, warehouseId: string, counted: Record<string, number>, by: string, date = new Date()) {
  return db.$transaction(async (tx) => {
    const wh = await tx.warehouse.findFirst({ where: { id: warehouseId, companyId } });
    if (!wh) throw new OpError("倉庫が見つかりません");
    const prods = await tx.product.findMany({ where: { companyId }, include: { levels: { where: { warehouseId } } } });
    const lines = [];
    let loss = 0, gain = 0;
    for (const p of prods) {
      if (!(p.id in counted)) continue;
      const c = counted[p.id];
      if (!Number.isInteger(c) || c < 0) throw new OpError(`「${p.name}」の数は0以上の整数で入力してください`);
      const sys = p.levels[0]?.qty ?? 0;
      lines.push({ productId: p.id, name: p.name, systemQty: sys, countedQty: c, unitCost: p.unitCost });
      const d = c - sys;
      if (d) {
        await adjustStock(tx, { productId: p.id, warehouseId, delta: d, kind: "棚卸調整", memo: `帳簿 ${sys} → 実数 ${c}` });
        if (d < 0) loss += -d * p.unitCost; else gain += d * p.unitCost;
      }
    }
    if (!lines.length) throw new OpError("数えた商品がありません");
    if (loss) await postJournal(tx, companyId, { date, memo: `${wh.name} 棚卸 不足分`, source: "棚卸", lines: [{ code: ACC.shrinkage, debit: loss }, { code: ACC.inventory, credit: loss }] });
    if (gain) await postJournal(tx, companyId, { date, memo: `${wh.name} 棚卸 超過分`, source: "棚卸", lines: [{ code: ACC.inventory, debit: gain }, { code: ACC.otherIncome, credit: gain }] });
    return tx.stockCount.create({ data: { companyId, warehouseId, countedAt: date, countedBy: by, diffAmount: gain - loss, lines: { create: lines } } });
  });
}

/* ───────── スマートレジ ───────── */

export type CartLine = { productId: string; qty: number; eatIn?: boolean };

export type SaleLine = { productId: string; name: string; qty: number; unitPrice: number; unitCost: number; taxRate: number; eatIn: boolean };

/** 会計の内容（その時点の値段・税率）を決める */
export async function saleLines(tx: Tx, companyId: string, input: CartLine[]): Promise<SaleLine[]> {
  const cart = input.filter((l) => l.qty > 0);
  if (!cart.length) throw new OpError("商品を選んでください");
  const prods = await tx.product.findMany({ where: { companyId, id: { in: cart.map((l) => l.productId) } } });
  return cart.map((l) => {
    const p = prods.find((x) => x.id === l.productId);
    if (!p || !Number.isInteger(l.qty)) throw new OpError("商品が見つかりません");
    const taxRate = saleRate(p.taxRate, l.eatIn === true);
    return { productId: p.id, name: p.name, qty: l.qty, unitPrice: taxIncluded(p.unitPrice, taxRate), unitCost: p.unitCost, taxRate, eatIn: taxRate !== p.taxRate };
  });
}

export async function completeSale(companyId: string, a: { warehouseId: string; cart: CartLine[]; method: "現金" | "カード" | "QR"; received: number; cashier: string; at?: Date }) {
  return db.$transaction(async (tx) => postSale(tx, companyId, { ...a, lines: await saleLines(tx, companyId, a.cart) }));
}

/** 売上を記録する。paid はオンラインで支払い済みの会計（在庫の数が足りなくても記録し、代金は未収入金にする） */
export async function postSale(tx: Tx, companyId: string, a: { warehouseId: string; lines: SaleLine[]; method: string; received: number; cashier: string; at?: Date; paid?: boolean }) {
  const at = a.at ?? new Date();
  const { lines } = a;
  const wh = await tx.warehouse.findFirst({ where: { id: a.warehouseId, companyId } });
  if (!wh) throw new OpError("レジの倉庫（店舗）が見つかりません");
  const { byRate, ...t } = posTotals(lines);
  const received = a.method === "現金" ? a.received : t.total;
  if (received < t.total) throw new OpError(`お預かりが足りません（合計 ${t.total.toLocaleString()}円）`);
  for (const l of lines) await adjustStock(tx, { productId: l.productId, warehouseId: wh.id, delta: -l.qty, kind: "レジ販売", at, allowNegative: a.paid });
  const number = await nextSeq(tx, companyId, "pos");
  const sale = await tx.posSale.create({ data: { companyId, number, warehouseId: wh.id, soldAt: at, cashier: a.cashier, method: a.method, ...t, received, change: received - t.total, lines: { create: lines } } });
  const cost = lines.reduce((s, l) => s + l.unitCost * l.qty, 0);
  await postJournal(tx, companyId, {
    date: at, memo: `レジ ${number}（${a.method}）`, source: "レジ", sourceRef: sale.id,
    lines: [{ code: a.paid ? ACC.gateway : a.method === "現金" ? ACC.cash : ACC.ar, debit: t.total }, ...byRate.flatMap((r) => [{ code: ACC.sales, credit: r.net, taxRate: r.rate }, { code: ACC.taxReceived, credit: r.tax, taxRate: r.rate }])],
  });
  if (cost) await postJournal(tx, companyId, { date: at, memo: `レジ ${number} 売上原価`, source: "レジ", sourceRef: sale.id, lines: [{ code: ACC.cogs, debit: cost }, { code: ACC.inventory, credit: cost }] });
  return sale;
}

/** 取消：在庫を戻し、逆仕訳 */
export const voidSale = (companyId: string, saleId: string) => db.$transaction((tx) => voidSaleTx(tx, companyId, saleId));

export async function voidSaleTx(tx: Tx, companyId: string, saleId: string, opts: { creditCode?: string; at?: Date } = {}) {
  await lockRow(tx, "PosSale", saleId);
  const s = await tx.posSale.findFirst({ where: { id: saleId, companyId }, include: { lines: true } });
  if (!s) throw new OpError("レシートが見つかりません");
  if (s.voided) throw new OpError("すでに取り消されています");
  for (const l of s.lines) await adjustStock(tx, { productId: l.productId, warehouseId: s.warehouseId, delta: l.qty, kind: "レジ取消", memo: s.number });
  const cost = s.lines.reduce((a, l) => a + l.unitCost * l.qty, 0);
  const now = opts.at ?? new Date();
  await postJournal(tx, companyId, { date: now, memo: `レジ ${s.number} 取消`, source: "レジ", sourceRef: s.id, lines: [...(splitByRate(s.lines, s.total, s.tax) ?? [{ rate: null, net: s.subtotal, tax: s.tax }]).flatMap((r) => [{ code: ACC.sales, debit: r.net, taxRate: r.rate }, { code: ACC.taxReceived, debit: r.tax, taxRate: r.rate }]), { code: opts.creditCode ?? (s.method === "現金" ? ACC.cash : ACC.ar), credit: s.total }] });
  if (cost) await postJournal(tx, companyId, { date: now, memo: `レジ ${s.number} 取消（原価）`, source: "レジ", sourceRef: s.id, lines: [{ code: ACC.inventory, debit: cost }, { code: ACC.cogs, credit: cost }] });
  return tx.posSale.update({ where: { id: s.id }, data: { voided: true } });
}

/** 在庫の最適化の提案数で、仕入先ごとに発注書の下書きを作る（発注中の商品は除く） */
export async function draftFromPlan(companyId: string, items: { productId: string; qty: number }[]) {
  const want = items.filter((i) => i.qty > 0);
  const prods = await db.product.findMany({ where: { companyId, id: { in: want.map((i) => i.productId) } } });
  const open = await db.purchaseLine.findMany({ where: { po: { companyId, status: { in: ["DRAFT", "ORDERED", "PARTIAL"] } } } });
  const pending = new Set(open.map((l) => l.productId));
  const bySup = new Map<string, { productId: string; qty: number }[]>();
  let noSupplier = 0, skipped = 0;
  for (const i of want) {
    const p = prods.find((x) => x.id === i.productId);
    if (!p) continue;
    if (!p.supplierId) { noSupplier++; continue; }
    if (pending.has(p.id)) { skipped++; continue; }
    bySup.set(p.supplierId, [...(bySup.get(p.supplierId) ?? []), { productId: p.id, qty: i.qty }]);
  }
  const wh = await db.$transaction((tx) => defaultWarehouse(tx, companyId));
  const made = [];
  for (const [supplierId, lines] of bySup)
    made.push(await createPurchaseOrder(companyId, { supplierId, warehouseId: wh.id, date: new Date(), memo: "在庫の最適化の提案から作成", lines }));
  return { made, skipped, noSupplier };
}
