// 在庫の最適化に使うデータ集め（会社IDで必ず絞り込む）
import { db } from "./db";
import { addDays } from "./format";
import { planItem, SERVICE_LEVELS, weeklyDemand, WEEKS, type Plan, type ServiceLevel } from "./stock-plan";

export const COVER_CHOICES = [14, 30, 60] as const;
export type PlanSettings = { level: ServiceLevel; cover: number };
export function parsePlanSettings(q: { level?: string; cover?: string }): PlanSettings {
  const l = Number(q.level), c = Number(q.cover);
  return { level: (l in SERVICE_LEVELS ? l : 95) as ServiceLevel, cover: (COVER_CHOICES as readonly number[]).includes(c) ? c : 30 };
}

export type PlanRow = Plan & {
  id: string; code: string; name: string; stock: number; onOrder: number; reorderAt: number; unitCost: number;
  supplier: string | null; supplierId: string | null; leadDays: number; weekly: number[];
};

export async function buildStockPlan(cid: string, st: PlanSettings, now = new Date()) {
  const since = addDays(now, -WEEKS * 7);
  const [products, moves, open] = await Promise.all([
    db.product.findMany({ where: { companyId: cid }, orderBy: { code: "asc" }, include: { supplier: true } }),
    db.stockMovement.findMany({ where: { product: { companyId: cid }, createdAt: { gte: since }, kind: { in: ["出庫", "レジ販売", "レジ取消"] } }, select: { productId: true, kind: true, qty: true, createdAt: true } }),
    db.purchaseLine.findMany({ where: { po: { companyId: cid, status: { in: ["DRAFT", "ORDERED", "PARTIAL"] } } }, select: { productId: true, qty: true, receivedQty: true } }),
  ]);
  const onOrder = new Map<string, number>();
  for (const l of open) onOrder.set(l.productId, (onOrder.get(l.productId) ?? 0) + l.qty - l.receivedQty);
  const byProduct = new Map<string, typeof moves>();
  for (const m of moves) byProduct.set(m.productId, [...(byProduct.get(m.productId) ?? []), m]);
  const z = SERVICE_LEVELS[st.level];
  const rows: PlanRow[] = products.map((p) => {
    const weekly = weeklyDemand(byProduct.get(p.id) ?? [], now);
    const leadDays = p.supplier?.leadDays ?? 7;
    const oo = onOrder.get(p.id) ?? 0;
    return {
      id: p.id, code: p.code, name: p.name, stock: p.stock, onOrder: oo, reorderAt: p.reorderAt, unitCost: p.unitCost,
      supplier: p.supplier?.name ?? null, supplierId: p.supplierId, leadDays, weekly,
      ...planItem({ stock: p.stock, onOrder: oo, reorderAt: p.reorderAt, weekly, leadDays, coverDays: st.cover, z }),
    };
  });
  const order = rows.filter((r) => r.orderQty > 0);
  return {
    rows, settings: st, weeks: WEEKS,
    summary: {
      toOrder: order.length,
      orderValue: order.reduce((a, r) => a + r.orderQty * r.unitCost, 0),
      stockout: rows.filter((r) => r.status === "欠品").length,
      excessValue: rows.reduce((a, r) => a + (r.status === "多すぎ" || r.status === "動きなし" ? r.excess * r.unitCost : 0), 0),
      idle: rows.filter((r) => r.status === "動きなし").length,
      reorderChanges: rows.filter((r) => r.daily > 0 && r.reorderPoint !== r.reorderAt).length,
    },
  };
}
