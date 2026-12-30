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
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
export function monthStart(y: number, m: number) { return new Date(`${y}-${pad(m)}-01T00:00:00+09:00`); }
