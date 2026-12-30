export const yen = (n: number) => (n < 0 ? "-¥" : "¥") + Math.abs(Math.round(n)).toLocaleString("ja-JP");
const pad = (n: number) => String(n).padStart(2, "0");
// 日付はすべて日本時間で扱う
export function jstParts(d: Date) {
  const j = new Date(d.getTime() + 9 * 3600 * 1000);
  return { y: j.getUTCFullYear(), m: j.getUTCMonth() + 1, d: j.getUTCDate(), h: j.getUTCHours(), mi: j.getUTCMinutes() };
}
export const ymd = (d: Date) => { const p = jstParts(d); return `${p.y}-${pad(p.m)}-${pad(p.d)}`; };
export const hm = (d?: Date | null) => { if (!d) return "-"; const p = jstParts(d); return `${pad(p.h)}:${pad(p.mi)}`; };
export const ym = (d: Date) => ymd(d).slice(0, 7);
export const todayStr = () => ymd(new Date());
/** "2026-12-11" を日本時間0時の Date に */
export const parseYmd = (s: string) => new Date(s + "T00:00:00+09:00");
/** 期日を過ぎたか。期日の当日はまだ過ぎていない */
export const isPastDue = (due: Date, now = new Date()) => ymd(due) < ymd(now);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
export function monthStart(y: number, m: number) { return new Date(`${y}-${pad(m)}-01T00:00:00+09:00`); }
export function lastMonths(n: number, base = new Date()) {
  const p = jstParts(base);
  const out: { label: string; key: string; from: Date; to: Date }[] = [];
  for (let k = n - 1; k >= 0; k--) {
    let y = p.y, m = p.m - k;
    while (m <= 0) { m += 12; y--; }
    const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
    out.push({ label: `${m}月`, key: `${y}-${pad(m)}`, from: monthStart(y, m), to: monthStart(ny, nm) });
  }
  return out;
}
export function calcTotals(lines: { qty: number; unitPrice: number; taxRate: number }[]) {
  // インボイス制度: 税率ごとに合計してから端数処理（切り捨て）
  const byRate = new Map<number, number>();
  for (const l of lines) byRate.set(l.taxRate, (byRate.get(l.taxRate) ?? 0) + l.qty * l.unitPrice);
  let subtotal = 0, tax = 0;
  for (const [rate, amt] of byRate) { subtotal += amt; tax += Math.floor((amt * rate) / 100); }
  return { subtotal, tax, total: subtotal + tax, byRate: [...byRate].sort((a, b) => b[0] - a[0]).map(([rate, amount]) => ({ rate, amount, tax: Math.floor((amount * rate) / 100) })) };
}
export const STATUS_LABEL: Record<string, string> = {
  RECEIVED: "受注", CONFIRMED: "確定", CANCELLED: "取消",
  ORDERED: "発注済み", RECEIVED_ALL: "入荷済み",
  DRAFT: "下書き", ISSUED: "発行済み", PARTIAL: "一部入金", PAID: "入金済み", VOID: "無効", OVERDUE: "期限超過",
};
