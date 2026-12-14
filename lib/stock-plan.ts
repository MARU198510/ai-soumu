// 在庫の最適化：売れ行きから発注点（いつ頼むか）と発注数（いくつ頼むか）を提案する（純粋な計算）

export const SERVICE_LEVELS = { 90: 1.2816, 95: 1.6449, 99: 2.3263 } as const;
export type ServiceLevel = keyof typeof SERVICE_LEVELS;
export const WEEKS = 12;

export type PlanInput = {
  stock: number;
  onOrder: number;
  reorderAt: number;
  weekly: number[]; // 直近 WEEKS 週の販売数（古い順）
  leadDays: number;
  coverDays: number; // 1回の発注で何日分をまかなうか
  z: number;
};
export type PlanStatus = "欠品" | "発注どき" | "適正" | "多すぎ" | "動きなし";
export type Plan = {
  daily: number; // 1日の平均販売数
  safety: number; // 安全在庫
  reorderPoint: number; // 提案の発注点
  orderQty: number; // 今頼むべき数
  daysLeft: number | null; // 今の在庫で何日もつか
  excess: number; // 多すぎる数
  status: PlanStatus;
};

export function planItem(p: PlanInput): Plan {
  const n = p.weekly.length || 1;
  const total = p.weekly.reduce((a, b) => a + b, 0);
  const daily = total / (n * 7);
  const mean = total / n;
  const sdWeek = n > 1 ? Math.sqrt(p.weekly.reduce((a, w) => a + (w - mean) ** 2, 0) / (n - 1)) : 0;
  const sdDaily = sdWeek / Math.sqrt(7);
  const lead = Math.max(1, p.leadDays);
  const safety = daily > 0 ? Math.ceil(p.z * sdDaily * Math.sqrt(lead)) : 0;
  const reorderPoint = daily > 0 ? Math.ceil(daily * lead + safety) : 0;
  const target = Math.ceil(daily * (lead + p.coverDays) + safety);
  const position = p.stock + p.onOrder;
  const orderQty = daily > 0 && position <= reorderPoint ? Math.max(0, target - position) : 0;
  const daysLeft = daily > 0 ? Math.floor(Math.max(0, p.stock) / daily) : null;
  const excess = daily > 0 ? Math.max(0, Math.floor(p.stock - (target * 2))) : Math.max(0, p.stock);
  let status: PlanStatus;
  if (p.stock <= 0 && daily > 0) status = "欠品";
  else if (daily === 0) status = p.stock > 0 ? "動きなし" : "適正";
  else if (orderQty > 0) status = "発注どき";
  else if (excess > 0) status = "多すぎ";
  else status = "適正";
  return { daily: Math.round(daily * 100) / 100, safety, reorderPoint, orderQty, daysLeft, excess, status };
}

/** 出庫の記録を週ごとの販売数にする（kind は出庫・レジ販売・レジ取消） */
export function weeklyDemand(moves: { kind: string; qty: number; createdAt: Date }[], now: Date, weeks = WEEKS) {
  const out = Array(weeks).fill(0) as number[];
  const start = now.getTime() - weeks * 7 * 86400000;
  for (const m of moves) {
    if (!["出庫", "レジ販売", "レジ取消"].includes(m.kind)) continue;
    const t = m.createdAt.getTime();
    if (t < start || t > now.getTime()) continue;
    const i = Math.min(weeks - 1, Math.floor((t - start) / (7 * 86400000)));
    out[i] += -m.qty; // 出庫はマイナスで記録されている。取消はプラスなので差し引かれる
  }
  return out.map((v) => Math.max(0, v));
}
