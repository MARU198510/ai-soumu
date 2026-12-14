"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { back, str } from "@/lib/action";
import { SmaregiError } from "@/lib/smaregi/client";
import { alignStock, connect, getLink, importProducts, syncAll } from "@/lib/smaregi/sync";

const P = "/settings/smaregi";
function fail(e: unknown, path = P): never {
  if (e instanceof SmaregiError) back(path, { error: e.message });
  throw e;
}

export async function smaregiConnect() {
  const s = await requireAdmin();
  let n = 0;
  try { n = await connect(s.cid); } catch (e) { fail(e); }
  await audit(s, "スマレジに接続", `${n}店舗`);
  back(P, { ok: `スマレジに接続できました。店舗 ${n} 件を読み込みました。下の「店舗と倉庫の対応」を確認してください。` });
}

export async function smaregiSaveSettings(f: FormData) {
  const s = await requireAdmin();
  await getLink(s.cid);
  const from = str(f, "importFrom");
  const d = /^\d{4}-\d{2}-\d{2}$/.test(from) ? new Date(`${from}T00:00:00+09:00`) : null;
  if (!d || Number.isNaN(d.getTime())) back(P, { error: "取り込み開始日を正しく入力してください" });
  await db.smaregiLink.update({
    where: { companyId: s.cid },
    data: {
      importSales: f.get("importSales") === "on",
      pushProducts: f.get("pushProducts") === "on",
      pushStock: f.get("pushStock") === "on",
      categoryId: str(f, "categoryId") || null,
      importFrom: d,
    },
  });
  const whs = new Set((await db.warehouse.findMany({ where: { companyId: s.cid }, select: { id: true } })).map((w) => w.id));
  for (const st of await db.smaregiStore.findMany({ where: { companyId: s.cid } })) {
    const v = str(f, `wh_${st.storeId}`);
    await db.smaregiStore.update({ where: { id: st.id }, data: { warehouseId: v && whs.has(v) ? v : null } });
  }
  await audit(s, "スマレジ連携の設定を変更");
  back(P, { ok: "設定を保存しました" });
}

export async function smaregiSyncNow() {
  const s = await requireAdmin();
  let r: Awaited<ReturnType<typeof syncAll>>;
  try { r = await syncAll(s.cid); } catch (e) { fail(e); }
  await audit(s, "スマレジと同期", r.summary);
  back(P, r.ok ? { ok: `同期しました：${r.summary}` } : { error: `同期で問題がありました：${r.summary}。下の「同期の記録」で内容を確認してください。` });
}

export async function smaregiImportProducts() {
  const s = await requireAdmin();
  let r: Awaited<ReturnType<typeof importProducts>>;
  try { r = await importProducts(s.cid); } catch (e) { fail(e); }
  await audit(s, "スマレジの商品を取り込み", `新規${r.created}・ひも付け${r.linked}`);
  back(P, { ok: `スマレジの商品を取り込みました（新しく登録 ${r.created}件・商品コードでひも付け ${r.linked}件・取り込み済み ${r.skipped}件）` });
}

export async function smaregiAlign(storeId: string, to: "smaregi" | "ours") {
  const s = await requireAdmin();
  const path = `${P}/stock?store=${encodeURIComponent(storeId)}`;
  let r: Awaited<ReturnType<typeof alignStock>>;
  try { r = await alignStock(s.cid, storeId, to); } catch (e) { fail(e, path); }
  await audit(s, to === "smaregi" ? "スマレジの在庫をAI総務に合わせた" : "AI総務の在庫をスマレジに合わせた", `${r.changed}品目`);
  if (r.errors.length) back(path, { error: `${r.changed}品目を合わせました。うまくいかなかった商品：${r.errors.slice(0, 5).join(" / ")}` });
  back(path, { ok: `${r.changed}品目の在庫を合わせました` });
}
