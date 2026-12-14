"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { back, str } from "@/lib/action";
import { draftFromPlan } from "@/lib/inventory-ops";
import { buildStockPlan, parsePlanSettings } from "@/lib/stock-plan-data";

// 提案はサーバー側で計算し直す（画面から送られた数字は使わない）
async function plan(f: FormData) {
  const s = await requireAdmin();
  const st = parsePlanSettings({ level: str(f, "level"), cover: str(f, "cover") });
  const ids = new Set(f.getAll("pid").map(String));
  const p = await buildStockPlan(s.cid, st);
  return { s, path: `/inventory/plan?level=${st.level}&cover=${st.cover}`, rows: p.rows.filter((r) => ids.has(r.id)) };
}

/** 選んだ商品の発注点を提案の値にする */
export async function applyReorderPoints(f: FormData) {
  const { s, path, rows } = await plan(f);
  const targets = rows.filter((r) => r.daily > 0 && r.reorderPoint !== r.reorderAt);
  if (!targets.length) back(path, { error: "変更する商品を選んでください（売れた実績のある商品だけ変更できます）" });
  await db.$transaction(targets.map((r) => db.product.updateMany({ where: { id: r.id, companyId: s.cid }, data: { reorderAt: r.reorderPoint } })));
  await audit(s, `在庫の最適化で発注点を変更（${targets.length}品目）`, targets.map((r) => `${r.name} ${r.reorderAt}→${r.reorderPoint}`).join("、").slice(0, 300));
  back(path, { ok: `${targets.length}品目の発注点を提案の値に変えました。` });
}

/** 選んだ商品の提案数で発注書の下書きを作る */
export async function draftPlanOrders(f: FormData) {
  const { s, path, rows } = await plan(f);
  const items = rows.filter((r) => r.orderQty > 0).map((r) => ({ productId: r.id, qty: r.orderQty }));
  if (!items.length) back(path, { error: "選んだ商品の中に、今発注が必要なものはありません（在庫が足りているか、すでに発注中です）" });
  const r = await draftFromPlan(s.cid, items);
  await audit(s, `在庫の最適化から発注書を作成（${r.made.length}件）`);
  const msg = r.made.length ? `発注書の下書きを ${r.made.length} 件作りました（${r.made.map((p) => p.number).join("、")}）。「発注」画面で確認して発注してください。` : "発注書は作りませんでした。";
  const extra = (r.skipped ? ` ${r.skipped}品目はすでに発注中です。` : "") + (r.noSupplier ? ` ${r.noSupplier}品目は仕入先が未設定です。` : "");
  back(path, r.made.length ? { ok: msg + extra } : { error: msg + extra });
}
