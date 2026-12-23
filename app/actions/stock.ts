"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { back, int, str } from "@/lib/action";
import { isTaxRate, rateLabel } from "@/lib/tax";

export async function addProduct(f: FormData) {
  const s = await requireAdmin();
  const code = str(f, "code"), name = str(f, "name"), unitPrice = int(f, "unitPrice"), unitCost = int(f, "unitCost"), reorderAt = int(f, "reorderAt");
  if (!code || !name || !(unitPrice >= 0) || !(unitCost >= 0)) back("/inventory", { error: "商品コード・商品名・単価・原価を入力してください" });
  const taxRate = int(f, "taxRate");
  if (!isTaxRate(taxRate)) back("/inventory", { error: "消費税率を選んでください" });
  if (await db.product.findUnique({ where: { companyId_code: { companyId: s.cid, code } } })) back("/inventory", { error: `商品コード ${code} はすでに使われています` });
  await db.product.create({ data: { companyId: s.cid, code, name, unitPrice, unitCost, taxRate, reorderAt: reorderAt >= 0 ? reorderAt : 0 } });
  await audit(s, "商品を追加", name);
  back("/inventory", { ok: `「${name}」を追加しました。在庫は「発注」から受け取ると増えます。` });
}


/** 選んだ商品の消費税率をまとめて変える（これから作る受注・発注・会計に使う。作成済みの伝票は変えない） */
export async function setTaxRate(f: FormData) {
  const s = await requireAdmin();
  const ids = f.getAll("ids").map(String), taxRate = int(f, "taxRate");
  if (!ids.length) back("/inventory", { error: "税率を変える商品を選んでください" });
  if (!isTaxRate(taxRate)) back("/inventory", { error: "消費税率を選んでください" });
  const r = await db.product.updateMany({ where: { companyId: s.cid, id: { in: ids } }, data: { taxRate } });
  await audit(s, `商品の消費税率を${rateLabel(taxRate)}に変更（${r.count}品目）`);
  back("/inventory", { ok: `${r.count}品目の消費税率を ${rateLabel(taxRate)} にしました。作成済みの受注・請求書・発注書は変わりません。` });
}
