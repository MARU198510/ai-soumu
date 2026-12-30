import type { Prisma } from "@prisma/client";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseYmd, todayStr, ymd } from "@/lib/format";
import { BILL_LABEL } from "@/components/ui";

// = + - @ で始まる文字は、表計算ソフトで数式として動かないようにする
const cell = (v: string | number) => `"${(typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : String(v)).replace(/"/g, '""')}"`;

export async function GET(req: Request) {
  const s = await getSession();
  if (!s || s.mcp || s.role !== "ADMIN") return new Response("forbidden", { status: 403 });
  const p = new URL(req.url).searchParams, ym = p.get("ym"), f = p.get("f");
  const where: Prisma.BillWhereInput = {
    ...(ym ? { period: ym } : {}),
    ...(f === "OVERDUE" ? { status: "ISSUED", dueDate: { lt: parseYmd(todayStr()) } } : f === "DRAFT" || f === "ISSUED" || f === "PAID" || f === "VOID" ? { status: f } : {}),
  };
  const bills = await db.bill.findMany({ where, include: { tenant: true }, orderBy: { number: "asc" } });
  const rows = [["番号", "契約企業番号", "会社名", "内容", "状態", "発行日", "支払期限", "入金日", "税抜", "消費税", "税込"], ...bills.map((b) => [b.number, b.tenant.code, b.tenant.name, b.title, BILL_LABEL[b.status][0], b.issueDate ? ymd(b.issueDate) : "", ymd(b.dueDate), b.paidAt ? ymd(b.paidAt) : "", b.subtotal, b.tax, b.total])];
  return new Response("\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n"), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=billing.csv" } });
}
