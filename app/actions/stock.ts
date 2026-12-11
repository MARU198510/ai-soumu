"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { back, int, str } from "@/lib/action";

export async function addProduct(f: FormData) {
  const s = await requireAdmin();
  const code = str(f, "code"), name = str(f, "name"), unitPrice = int(f, "unitPrice"), unitCost = int(f, "unitCost"), reorderAt = int(f, "reorderAt");
  if (!code || !name || !(unitPrice >= 0) || !(unitCost >= 0)) back("/inventory", { error: "商品コード・商品名・単価・原価を入力してください" });
  if (await db.product.findUnique({ where: { companyId_code: { companyId: s.cid, code } } })) back("/inventory", { error: `商品コード ${code} はすでに使われています` });
  await db.product.create({ data: { companyId: s.cid, code, name, unitPrice, unitCost, reorderAt: reorderAt >= 0 ? reorderAt : 0 } });
  await audit(s, "商品を追加", name);
  back("/inventory", { ok: `「${name}」を追加しました。在庫は「発注」から受け取ると増えます。` });
}

