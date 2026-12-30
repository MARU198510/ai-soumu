/** サーバー起動時の処理（自動同期とライセンスの確認）。Node.js のときだけ読み込む */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await (await import("./lib/auto-sync")).startAutoSync();
}
