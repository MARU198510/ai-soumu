/** サーバー起動時の処理：スマレジ連携の自動同期（.env の SMAREGI_AUTO_SYNC_MINUTES 分ごと。既定10分、0で停止） */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { smaregiConfig } = await import("./lib/smaregi/client");
  if (!smaregiConfig()) return;
  const minutes = Number(process.env.SMAREGI_AUTO_SYNC_MINUTES ?? 10);
  if (!(minutes > 0)) return;
  const tick = async () => {
    try {
      const { linkedCompanies, syncAll } = await import("./lib/smaregi/sync");
      const { db } = await import("./lib/db");
      for (const cid of await linkedCompanies()) {
        // 店舗の対応がまだなら何もしない（画面で「接続を確認」→設定してから）
        if (!(await db.smaregiStore.count({ where: { companyId: cid, warehouseId: { not: null } } }))) continue;
        const r = await syncAll(cid);
        if (!r.ok) console.warn(`[スマレジ] ${r.summary}`);
      }
    } catch (e) {
      console.warn(`[スマレジ] 自動同期できませんでした: ${(e as Error).message}`);
    }
  };
  setTimeout(tick, 30_000);
  setInterval(tick, minutes * 60_000);
  console.log(`[スマレジ] ${minutes}分ごとに自動で同期します`);
}
