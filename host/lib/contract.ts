import { addDays, ymd } from "./format";
import type { LicensePayload } from "./license-token";

export const FEATURES = [
  { key: "inventory", label: "在庫・発注・棚卸" },
  { key: "pos", label: "スマートレジ" },
  { key: "forecast", label: "売上・資金繰り予測" },
  { key: "bank", label: "銀行・カード明細" },
  { key: "payments", label: "オンライン決済" },
  { key: "hr", label: "人事・給与" },
  { key: "stockplan", label: "在庫の最適化" },
  { key: "smaregi", label: "スマレジ連携" },
  { key: "ai", label: "AI機能" },
] as const;
export const featureLabel = (k: string) => FEATURES.find((f) => f.key === k)?.label ?? k;

export type PlanLike = {
  name: string; priceMonthly: number | null; priceYearly: number | null;
  maxAdmins: number | null; maxEmployees: number | null; maxWarehouses: number | null; aiMonthly: number; features: string[];
};
export type OptionLike = { name: string; priceMonthly: number | null; priceYearly: number | null; feature: string | null; addAi: number; addAdmins: number; addEmployees: number };
export type TenantLike = {
  id: string; code: string; name: string; status: "TRIAL" | "ACTIVE" | "SUSPENDED"; cycle: "MONTHLY" | "YEARLY";
  trialEnd: Date | null; billFrom: Date | null; endDate: Date | null; priceOverride: number | null; licVersion: number;
  plan: PlanLike; options: { qty: number; option: OptionLike }[];
};

export type Eff = "TRIAL" | "TRIAL_OVER" | "ACTIVE" | "SUSPENDED" | "ENDED";
export const EFF_LABEL: Record<Eff, { label: string; tone: string }> = {
  TRIAL: { label: "お試し中", tone: "pri" }, TRIAL_OVER: { label: "お試し終了", tone: "warn" }, ACTIVE: { label: "契約中", tone: "ok" },
  SUSPENDED: { label: "停止中", tone: "ng" }, ENDED: { label: "解約済み", tone: "" },
};

/** 日付の期限（その日の終わりまで有効）を過ぎたか。日付は日本時間0時で保存している */
const passed = (d: Date | null, now: Date) => d !== null && now >= addDays(d, 1);

/** 今日の時点での契約の状態 */
export function effective(t: Pick<TenantLike, "status" | "trialEnd" | "endDate">, now = new Date()): Eff {
  if (passed(t.endDate, now)) return "ENDED";
  if (t.status === "SUSPENDED") return "SUSPENDED";
  if (t.status === "TRIAL") return passed(t.trialEnd, now) ? "TRIAL_OVER" : "TRIAL";
  return "ACTIVE";
}

/** ライセンスの中身を作る。until を過ぎない範囲で、契約の終わりまで有効にする */
export function buildPayload(t: TenantLike, until: Date, opt: { trialAi: number }, now = new Date()): LicensePayload {
  const e = effective(t, now), p = t.plan;
  const sum = (k: "addAi" | "addAdmins" | "addEmployees") => t.options.reduce((a, o) => a + o.option[k] * o.qty, 0);
  const plus = (n: number | null, add: number) => (n === null ? null : n + add);
  const features = [...new Set([...p.features, ...t.options.flatMap((o) => (o.option.feature ? [o.option.feature] : []))])];
  const ends = [until, t.endDate && addDays(t.endDate, 1), t.status === "TRIAL" && t.trialEnd ? addDays(t.trialEnd, 1) : null].flatMap((d) => (d ? [d.getTime()] : []));
  return {
    v: 1, id: t.id, ver: t.licVersion, code: t.code, name: t.name, plan: p.name,
    status: e === "TRIAL" ? "trial" : e === "ACTIVE" ? "active" : e === "SUSPENDED" ? "suspended" : "ended",
    features,
    limits: {
      admins: plus(p.maxAdmins, sum("addAdmins")), employees: plus(p.maxEmployees, sum("addEmployees")), warehouses: p.maxWarehouses,
      ai: e === "TRIAL" ? Math.min(opt.trialAi, p.aiMonthly + sum("addAi")) : p.aiMonthly + sum("addAi"),
    },
    iat: now.getTime(), exp: Math.min(...ends),
  };
}

/* ---------- 請求 ---------- */

export type Line = { name: string; qty: number; unitPrice: number };

/** 1回の請求の明細。料金が未設定のものがあれば missing に名前を入れる */
export function billLines(t: TenantLike): { lines: Line[]; missing: string[] } {
  const y = t.cycle === "YEARLY", unit = y ? "年額" : "月額";
  const missing: string[] = [], lines: Line[] = [];
  const add = (name: string, qty: number, price: number | null) => (price === null ? missing.push(name) : lines.push({ name: `${name}（${unit}）`, qty, unitPrice: price }));
  add(`AI総務 ${t.plan.name}プラン`, 1, t.priceOverride ?? (y ? t.plan.priceYearly : t.plan.priceMonthly));
  for (const o of t.options) add(`オプション ${o.option.name}`, o.qty, y ? o.option.priceYearly : o.option.priceMonthly);
  return { lines, missing };
}

/** 月ぎめに直した売上（税抜）。料金が未設定なら null */
export function monthlyValue(t: TenantLike) {
  const { lines, missing } = billLines(t);
  if (missing.length) return null;
  const sum = lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
  return t.cycle === "YEARLY" ? Math.round(sum / 12) : sum;
}

const monthNo = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;

/** その月分（YYYY-MM）を請求するか */
export function billsIn(t: Pick<TenantLike, "status" | "cycle" | "billFrom" | "endDate">, ym: string) {
  if (t.status !== "ACTIVE" || !t.billFrom) return false;
  const diff = monthNo(ym) - monthNo(ymd(t.billFrom));
  if (diff < 0) return false;
  if (t.endDate && ymd(t.endDate) < `${ym}-01`) return false;
  return t.cycle === "MONTHLY" || diff % 12 === 0;
}

export function periodTitle(cycle: "MONTHLY" | "YEARLY", ym: string) {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  if (cycle === "MONTHLY") return `${y}年${m}月分`;
  return `${y}年${m}月〜${m === 1 ? y : y + 1}年${m === 1 ? 12 : m - 1}月分`;
}

/** 支払期限：前月末。もう近い・過ぎているときは作成日の14日後 */
export function dueDate(ym: string, now = new Date()) {
  const end = addDays(new Date(`${ym}-01T00:00:00+09:00`), -1);
  const min = addDays(new Date(`${ymd(now)}T00:00:00+09:00`), 14);
  return end > min ? end : min;
}

/** 消費税10%（税率ごとに1回、切り捨て） */
export function billTotals(lines: { qty: number; unitPrice: number }[]) {
  const subtotal = lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
  const tax = Math.floor(subtotal / 10);
  return { subtotal, tax, total: subtotal + tax };
}
