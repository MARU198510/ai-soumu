"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { attempt, back, int, str } from "@/lib/action";
import { receiveStock } from "@/lib/ops";

export async function addProduct(f: FormData) {
  const s = await requireAdmin();
  const code = str(f, "code"), name = str(f, "name"), unitPrice = int(f, "unitPrice"), unitCost = int(f, "unitCost"), reorderAt = int(f, "reorderAt");
  if (!code || !name || !(unitPrice >= 0) || !(unitCost >= 0)) back("/inventory", { error: "商品コード・商品名・単価・原価を入力してください" });
  if (await db.product.findUnique({ where: { companyId_code: { companyId: s.cid, code } } })) back("/inventory", { error: `商品コード ${code} はすでに使われています` });
  await db.product.create({ data: { companyId: s.cid, code, name, unitPrice, unitCost, reorderAt: reorderAt >= 0 ? reorderAt : 0 } });
  await audit(s, "商品を追加", name);
  back("/inventory", { ok: `「${name}」を追加しました。在庫は「入庫」で増やしてください。` });
}

export async function receive(id: string, f: FormData) {
  const s = await requireAdmin();
  const qty = int(f, "qty");
  return attempt("/inventory", "入庫しました。在庫を増やし、仕入の仕訳を作りました。", async () => {
    await receiveStock(s.cid, id, qty);
    const p = await db.product.findUnique({ where: { id } });
    await audit(s, `入庫 ${qty}個（仕入仕訳を自動作成）`, p?.name);
  });
}
