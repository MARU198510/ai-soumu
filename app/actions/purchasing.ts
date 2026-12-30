"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { limitProblem } from "@/lib/license";
import { audit, requireAdmin } from "@/lib/auth";
import { attempt, back, int, str } from "@/lib/action";
import { OpError } from "@/lib/errors";
import { parseYmd } from "@/lib/format";
import { cancelPurchaseOrder, createPurchaseOrder, draftReorders, payPurchaseOrder, placePurchaseOrder, postStockCount, receivePurchaseOrder, transferStock } from "@/lib/inventory-ops";

export async function addSupplier(f: FormData) {
  const s = await requireAdmin();
  const name = str(f, "name");
  if (!name) back("/suppliers", { error: "仕入先名を入力してください" });
  const lead = int(f, "leadDays");
  await db.supplier.create({ data: { companyId: s.cid, name, contact: str(f, "contact") || null, phone: str(f, "phone") || null, email: str(f, "email") || null, leadDays: lead >= 0 ? lead : 7, payeeName: str(f, "payeeName") || null } });
  await audit(s, "仕入先を追加", name);
  back("/suppliers", { ok: `「${name}」を追加しました` });
}

export async function setProductSupplier(f: FormData) {
  const s = await requireAdmin();
  const productId = str(f, "productId"), supplierId = str(f, "supplierId") || null;
  const reorderAt = int(f, "reorderAt");
  if (supplierId && !(await db.supplier.findFirst({ where: { id: supplierId, companyId: s.cid } }))) back("/suppliers", { error: "仕入先が見つかりません" });
  await db.product.updateMany({ where: { id: productId, companyId: s.cid }, data: { supplierId, ...(reorderAt >= 0 ? { reorderAt } : {}) } });
  await audit(s, "商品の仕入先・発注の目安を変更");
  back("/suppliers", { ok: "保存しました" });
}

export async function newPurchaseOrder(f: FormData) {
  const s = await requireAdmin();
  const lines = [0, 1, 2, 3, 4].map((i) => ({ productId: str(f, `p${i}`), qty: int(f, `q${i}`), unitCost: int(f, `c${i}`) })).filter((l) => l.productId);
  let id = "";
  try {
    const po = await createPurchaseOrder(s.cid, { supplierId: str(f, "supplierId"), warehouseId: str(f, "warehouseId"), date: str(f, "date") ? parseYmd(str(f, "date")) : new Date(), memo: str(f, "memo") || undefined, lines });
    await audit(s, "発注書を作成", po.number);
    id = po.id;
  } catch (e) {
    if (e instanceof OpError) back("/purchasing/new", { error: e.message });
    throw e;
  }
  redirect(`/purchasing/${id}?ok=${encodeURIComponent("発注書の下書きを作りました。内容を確認して「発注する」を押してください。")}`);
}

export async function autoReorder() {
  const s = await requireAdmin();
  return attempt("/purchasing", "", async () => {
    const r = await draftReorders(s.cid);
    await audit(s, `在庫不足から発注書を自動作成（${r.made.length}件）`);
    const msg = r.made.length ? `発注書の下書きを ${r.made.length} 件作りました（${r.made.map((p) => p.number).join("、")}）。` : "新しく発注が必要な商品はありませんでした。";
    const extra = (r.skipped ? ` ${r.skipped}品目はすでに発注中です。` : "") + (r.noSupplier ? ` ${r.noSupplier}品目は仕入先が未設定です。` : "");
    back("/purchasing", { ok: msg + extra });
  });
}

const poPath = (id: string) => `/purchasing/${id}`;
export async function placePO(id: string) {
  const s = await requireAdmin();
  return attempt(poPath(id), "発注しました。商品が届いたら「受け取り」を登録してください。", async () => { await placePurchaseOrder(s.cid, id); await audit(s, "発注書を発注済みに"); });
}
export async function cancelPO(id: string) {
  const s = await requireAdmin();
  return attempt(poPath(id), "発注書を取り消しました。", async () => { await cancelPurchaseOrder(s.cid, id); await audit(s, "発注書を取り消し"); });
}
export async function receivePO(id: string, f: FormData) {
  const s = await requireAdmin();
  const q: Record<string, number> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("r_")) q[k.slice(2)] = Number(v || 0);
  return attempt(poPath(id), "受け取りを登録しました。在庫を増やし、仕入の仕訳を作りました。", async () => {
    const po = await receivePurchaseOrder(s.cid, id, q);
    await audit(s, "発注品を受け取り（在庫加算・仕入仕訳）", po.number);
  });
}
export async function payPO(id: string) {
  const s = await requireAdmin();
  return attempt(poPath(id), "支払いを登録しました。買掛金を消し込む仕訳を作りました。", async () => {
    const po = await payPurchaseOrder(s.cid, id);
    await audit(s, "仕入代金を支払い", po.number);
  });
}

export async function addWarehouse(f: FormData) {
  const s = await requireAdmin();
  const name = str(f, "name");
  if (!name) back("/inventory", { error: "倉庫・店舗の名前を入力してください" });
  const over = await limitProblem("warehouses");
  if (over) back("/inventory", { error: over });
  await db.warehouse.create({ data: { companyId: s.cid, name } });
  await audit(s, "倉庫・店舗を追加", name);
  back("/inventory", { ok: `「${name}」を追加しました` });
}

export async function transfer(f: FormData) {
  const s = await requireAdmin();
  return attempt("/inventory", "在庫を移動しました。", async () => {
    const r = await transferStock(s.cid, { productId: str(f, "productId"), from: str(f, "from"), to: str(f, "to"), qty: int(f, "qty") });
    await audit(s, `在庫を移動 ${int(f, "qty")}個（${r.from.name}→${r.to.name}）`, r.product.name);
  });
}

export async function submitCount(warehouseId: string, f: FormData) {
  const s = await requireAdmin();
  const counted: Record<string, number> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("c_") && String(v).trim() !== "") counted[k.slice(2)] = Number(v);
  return attempt(`/stocktake?w=${warehouseId}`, "棚卸を登録しました。差があった分は在庫と仕訳に反映しました。", async () => {
    const c = await postStockCount(s.cid, warehouseId, counted, s.name);
    await audit(s, `棚卸を登録（差額 ${c.diffAmount.toLocaleString()}円）`);
  });
}
