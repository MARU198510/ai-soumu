import { getSession } from "@/lib/auth";
import { ledger } from "@/lib/ledger";
import { addDays, parseYmd, ymd } from "@/lib/format";
import { rateLabel } from "@/lib/tax";

// 摘要などが = + - @ で始まると表計算ソフトで数式として動くため、文字として扱わせる
const cell = (v: string | number | null) => {
  const s = String(v ?? "");
  return `"${(typeof v === "string" && /^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
};

/** 総勘定元帳・出納帳の CSV */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s || s.role !== "ADMIN") return new Response("forbidden", { status: 403 });
  const q = new URL(req.url).searchParams;
  const from = parseYmd(q.get("from") ?? ""), to = parseYmd(q.get("to") ?? "");
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return new Response("bad request", { status: 400 });
  const list = await ledger(s.cid, from, addDays(to, 1), q.get("a") || undefined);
  const rows: (string | number | null)[][] = [["科目コード", "勘定科目", "日付", "摘要", "相手科目", "税率", "借方", "貸方", "残高"]];
  for (const a of list) {
    if (a.carries) rows.push([a.code, a.name, ymd(from), "前からの繰越", "", "", "", "", a.opening]);
    for (const l of a.rows) rows.push([a.code, a.name, ymd(l.date), l.memo, l.other, l.taxRate ? rateLabel(l.taxRate) : "", l.debit, l.credit, l.balance]);
  }
  return new Response("\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=ledger.csv" },
  });
}
