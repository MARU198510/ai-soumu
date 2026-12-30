"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin, requirePos } from "@/lib/auth";
import { back } from "@/lib/action";
import { OpError } from "@/lib/errors";
import { completeSale, voidSale, type CartLine } from "@/lib/inventory-ops";

export type SaleResult = { ok: true; id: string; number: string; total: number; change: number } | { ok: false; error: string };

export async function checkout(input: { warehouseId: string; cart: CartLine[]; method: "現金" | "カード" | "QR"; received: number }): Promise<SaleResult> {
  const s = await requirePos();
  if (!["現金", "カード", "QR"].includes(input.method)) return { ok: false, error: "支払い方法を選んでください" };
  try {
    const sale = await completeSale(s.cid, { ...input, cashier: s.name });
    await audit(s, `レジ会計 ${sale.total.toLocaleString()}円（${sale.method}）`, sale.number);
    return { ok: true, id: sale.id, number: sale.number, total: sale.total, change: sale.change };
  } catch (e) {
    if (e instanceof OpError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function voidPosSale(id: string) {
  const s = await requireAdmin();
  const sale = await db.posSale.findFirst({ where: { id, companyId: s.cid }, select: { source: true } });
  if (sale?.source === "スマレジ") back(`/pos/receipt/${id}`, { error: "スマレジから取り込んだ会計は、スマレジ側で取り消してください。次の同期でこちらにも反映されます。" });
  if (await db.onlinePayment.count({ where: { posSaleId: id, companyId: s.cid } })) back(`/pos/receipt/${id}`, { error: "スマホ決済の会計は、Stripe の管理画面で返金してください。返金すると、数分でこちらの会計も自動で取り消されます。" });
  try {
    const v = await voidSale(s.cid, id);
    await audit(s, "レジ会計を取り消し", v.number);
  } catch (e) {
    if (e instanceof OpError) back(`/pos/receipt/${id}`, { error: e.message });
    throw e;
  }
  back(`/pos/receipt/${id}`, { ok: "取り消しました。在庫を戻し、売上の取消仕訳を作りました。" });
}

export async function setPosAllowed(userId: string, allow: boolean) {
  const s = await requireAdmin();
  const u = await db.user.findFirst({ where: { id: userId, companyId: s.cid } });
  if (!u) back("/admin/users", { error: "アカウントが見つかりません" });
  await db.user.update({ where: { id: u.id }, data: { canUsePos: allow } });
  if (u.canUsePos !== allow) await audit(s, allow ? "レジの利用を許可" : "レジの利用を解除", u.name);
  back("/admin/users", { ok: `${u.name}さんのレジ利用を${allow ? "許可" : "解除"}しました` });
}
