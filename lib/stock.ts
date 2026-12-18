import { lockRow, type Tx } from "./db";
import { OpError } from "./errors";

export async function defaultWarehouse(tx: Tx, companyId: string) {
  const w = await tx.warehouse.findFirst({ where: { companyId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
  if (!w) throw new OpError("倉庫が登録されていません");
  return w;
}

/** 倉庫別在庫と商品の合計在庫を同時に増減し、履歴を残す */
export async function adjustStock(tx: Tx, a: { productId: string; warehouseId: string; delta: number; kind: string; memo?: string; at?: Date; allowNegative?: boolean; fromSmaregi?: boolean }) {
  if (a.delta === 0) return;
  const lv = await tx.stockLevel.upsert({
    where: { productId_warehouseId: { productId: a.productId, warehouseId: a.warehouseId } },
    create: { productId: a.productId, warehouseId: a.warehouseId, qty: 0 },
    update: {},
    include: { product: true, warehouse: true },
  });
  // 同時に売れたときに在庫の確認がすり抜けないよう、行をロックして最新の数を読み直す
  await lockRow(tx, "StockLevel", lv.id);
  lv.qty = (await tx.stockLevel.findUniqueOrThrow({ where: { id: lv.id }, select: { qty: true } })).qty;
  if (!a.allowNegative && lv.qty + a.delta < 0) throw new OpError(`「${lv.product.name}」の在庫が${lv.warehouse.name}で足りません（在庫 ${lv.qty} / 必要 ${-a.delta}）`);
  await tx.stockLevel.update({ where: { id: lv.id }, data: { qty: { increment: a.delta } } });
  await tx.product.update({ where: { id: a.productId }, data: { stock: { increment: a.delta } } });
  await tx.stockMovement.create({ data: { productId: a.productId, warehouseId: a.warehouseId, kind: a.kind, qty: a.delta, memo: a.memo, fromSmaregi: a.fromSmaregi ?? false, ...(a.at ? { createdAt: a.at } : {}) } });
}

/** 移動平均法：入庫時に単価を更新 */
export function movingAverage(stock: number, cost: number, inQty: number, inCost: number) {
  const base = Math.max(stock, 0);
  if (base + inQty <= 0) return inCost;
  return Math.round((base * cost + inQty * inCost) / (base + inQty));
}
