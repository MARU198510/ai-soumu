/** 「令和8年12月20日」「R8.12.20」「2026/12/20」などを YYYY-MM-DD にする。読めないときや無い日付は空文字 */
export function parseJpDate(s: string): string {
  const t = s.normalize("NFKC").replace(/\s+/g, "").replace(/元年/, "1年");
  const m = t.match(/(令和|平成|R|H)?(\d{1,4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})/i);
  if (!m) return "";
  const era = m[1]?.toUpperCase(), n = Number(m[2]);
  const y = era === "令和" || era === "R" ? (n < 100 ? 2018 + n : n) : era === "平成" || era === "H" ? (n < 100 ? 1988 + n : n) : n < 100 ? 2000 + n : n;
  const mo = Number(m[3]), d = Number(m[4]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1990 || y > 2100 || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return "";
  return dt.toISOString().slice(0, 10);
}
