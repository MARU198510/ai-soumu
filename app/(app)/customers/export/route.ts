import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

// Excel で開いたときに「=」などで始まる値が数式として動かないよう、先頭に ' を付ける
const cell = (v: unknown) => { const t = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(t) ? "'" + t : t).replace(/"/g, '""')}"`; };

export async function GET() {
  const s = await getSession();
  if (!s || s.role !== "ADMIN") return new Response("forbidden", { status: 403 });
  const list = await db.customer.findMany({ where: { companyId: s.cid }, orderBy: { name: "asc" } });
  const rows = [["会社名", "担当者", "業種", "電話番号", "メールアドレス", "住所"], ...list.map((c) => [c.name, c.contact, c.industry, c.phone, c.email, c.address])];
  const body = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response(body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=customers.csv" } });
}
