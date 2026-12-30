/** サーバー起動時の処理：スマレジ連携・銀行API・オンライン決済の自動同期 */
export async function startAutoSync() {
  await bankAutoSync();
  await smaregiAutoSync();
  await payAutoSync();
  await licenseAutoCheck();
}

/** 運営の管理システムにライセンスを確認する（起動時と12時間ごと。LICENSE_HOST_URL があるときだけ） */
async function licenseAutoCheck() {
  const { licenseConfig, checkLicense } = await import("./license");
  if (!licenseConfig()?.host) return;
  setTimeout(checkLicense, 10_000);
  setInterval(checkLicense, 12 * 3600_000);
  console.log("[ライセンス] 12時間ごとに契約と新しい版を確認します");
}

/** オンライン決済（Stripe）の支払い・手数料・振込を .env の PAY_AUTO_SYNC_MINUTES 分ごとに確認する（既定5分、0で停止） */
async function payAutoSync() {
  const { payConfig } = await import("./pay/client");
  if (!payConfig()) return;
  const minutes = Number(process.env.PAY_AUTO_SYNC_MINUTES ?? 5);
  if (!(minutes > 0)) return;
  const tick = async () => {
    try {
      if (!(await syncAllowed("payments"))) return;
      const { activeGateway, payCompanies, syncPayments } = await import("./pay/ops");
      for (const cid of await payCompanies()) if (await activeGateway(cid)) await syncPayments(cid);
    } catch (e) {
      console.warn(`[オンライン決済] 確認できませんでした: ${(e as Error).message}`);
    }
  };
  setTimeout(tick, 15_000);
  setInterval(tick, minutes * 60_000);
  console.log(`[オンライン決済] ${minutes}分ごとに支払いの状況を自動で確認します`);
}

/** GMOあおぞらネット銀行の明細と残高を .env の BANK_AUTO_SYNC_MINUTES 分ごとに取り込む（既定60分、0で停止） */
async function bankAutoSync() {
  const { gmoConfig } = await import("./bank/gmo");
  if (!gmoConfig()) return;
  const minutes = Number(process.env.BANK_AUTO_SYNC_MINUTES ?? 60);
  if (!(minutes > 0)) return;
  const tick = async () => {
    try {
      if (!(await syncAllowed("bank"))) return;
      const { gmoCompanies, syncGmo } = await import("./bank/gmo");
      for (const cid of await gmoCompanies()) {
        try { await syncGmo(cid); } catch (e) { console.warn(`[銀行] 取り込めませんでした: ${(e as Error).message}`); }
      }
    } catch (e) {
      console.warn(`[銀行] 自動取り込みできませんでした: ${(e as Error).message}`);
    }
  };
  setTimeout(tick, 45_000);
  setInterval(tick, minutes * 60_000);
  console.log(`[銀行] ${minutes}分ごとに銀行の明細を自動で取り込みます`);
}

/** スマレジ連携の自動同期（.env の SMAREGI_AUTO_SYNC_MINUTES 分ごと。既定10分、0で停止） */
async function smaregiAutoSync() {
  const { smaregiConfig } = await import("./smaregi/client");
  if (!smaregiConfig()) return;
  const minutes = Number(process.env.SMAREGI_AUTO_SYNC_MINUTES ?? 10);
  if (!(minutes > 0)) return;
  const tick = async () => {
    try {
      if (!(await syncAllowed("smaregi"))) return;
      const { linkedCompanies, syncAll } = await import("./smaregi/sync");
      const { db } = await import("./db");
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

/** 停止中や、プランに含まれない連携は自動で動かさない */
async function syncAllowed(feature: string) {
  const { featureAllowed } = await import("./license");
  return featureAllowed(feature);
}
