"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { attempt, back, int, str } from "@/lib/action";
import { confirmOrder, createOrder, issueInvoice, recordPayment } from "@/lib/ops";
import { closeStaleQuietly } from "@/lib/pay/ops";
import { parseYmd } from "@/lib/format";

export async function newOrder(f: FormData) {
  const s = await requireAdmin();
  const customerId = str(f, "customerId");
  const lines: { productId: string; qty: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const productId = str(f, `p${i}`), qty = int(f, `q${i}`);
    if (productId) lines.push({ productId, qty });
  }
  const c = await db.customer.findFirst({ where: { id: customerId, companyId: s.cid } });
  if (!c) back("/orders/new", { error: "顧客を選んでください" });
  const date = str(f, "date") ? parseYmd(str(f, "date")) : new Date();
  return attempt("/orders", "受注を登録しました。内容を確認して「確定」を押すと請求書の下書きができます。", async () => {
    const o = await createOrder(s.cid, c.id, date, lines);
    await audit(s, "受注を登録", `${o.number} ${c.name}`);
  });
}

export async function confirm(id: string) {
  const s = await requireAdmin();
  return attempt("/orders", "受注を確定しました。在庫を引き当て、請求書の下書きを作りました。", async () => {
    const inv = await confirmOrder(s.cid, id);
    await audit(s, "受注を確定（在庫引当・請求書下書き作成）", inv.number);
  });
}

export async function cancelOrder(id: string) {
  const s = await requireAdmin();
  const n = await db.order.updateMany({ where: { id, companyId: s.cid, status: "RECEIVED" }, data: { status: "CANCELLED" } });
  if (n.count) await audit(s, "受注を取り消し");
  back("/orders", n.count ? { ok: "受注を取り消しました" } : { error: "取り消せるのは確定前の受注だけです" });
}

export async function issue(id: string) {
  const s = await requireAdmin();
  return attempt(`/invoices/${id}`, "請求書を発行しました。売上の仕訳を自動で作りました。", async () => {
    const inv = await issueInvoice(s.cid, id, new Date());
    await audit(s, "請求書を発行（売上仕訳を自動作成）", inv.number);
  });
}

export async function pay(id: string, f: FormData) {
  const s = await requireAdmin();
  const amount = int(f, "amount"), date = str(f, "date");
  return attempt(`/invoices/${id}`, "入金を登録しました。消込の仕訳を自動で作りました。", async () => {
    const inv = await recordPayment(s.cid, id, amount, date ? parseYmd(date) : new Date());
    await audit(s, `入金を登録 ${amount.toLocaleString()}円`, inv.number);
    await closeStaleQuietly(s.cid);
  });
}
