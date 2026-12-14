"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { back, str } from "@/lib/action";

function fields(f: FormData) {
  return { name: str(f, "name"), contact: str(f, "contact") || null, email: str(f, "email") || null, phone: str(f, "phone") || null, address: str(f, "address") || null, industry: str(f, "industry") || null, memo: str(f, "memo") || null, payerName: str(f, "payerName") || null };
}

export async function createCustomer(f: FormData) {
  const s = await requireAdmin();
  const d = fields(f);
  if (!d.name) back("/customers/new", { error: "会社名を入力してください" });
  const c = await db.customer.create({ data: { ...d, companyId: s.cid } });
  await audit(s, "顧客を追加", c.name);
  redirect(`/customers/${c.id}?ok=${encodeURIComponent("顧客を追加しました")}`);
}

export async function updateCustomer(id: string, f: FormData) {
  const s = await requireAdmin();
  const d = fields(f);
  if (!d.name) back(`/customers/${id}`, { error: "会社名を入力してください" });
  await db.customer.updateMany({ where: { id, companyId: s.cid }, data: d });
  await audit(s, "顧客を編集", d.name);
  back(`/customers/${id}`, { ok: "保存しました" });
}

export async function addNote(id: string, f: FormData) {
  const s = await requireAdmin();
  const c = await db.customer.findFirst({ where: { id, companyId: s.cid } });
  const body = str(f, "body");
  if (!c || !body) back(`/customers/${id}`, { error: "内容を入力してください" });
  await db.customerNote.create({ data: { customerId: id, kind: str(f, "kind") || "メモ", body, author: s.name } });
  await audit(s, "対応履歴を追加", c.name);
  back(`/customers/${id}`, { ok: "対応履歴を追加しました" });
}
