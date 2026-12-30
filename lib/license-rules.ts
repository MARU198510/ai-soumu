import type { LicensePayload } from "./license-token";

export const FEATURE_LABEL: Record<string, string> = {
  inventory: "在庫・発注・棚卸", pos: "スマートレジ", forecast: "売上・資金繰り予測", bank: "銀行・カード明細", payments: "オンライン決済",
  hr: "人事・給与", stockplan: "在庫の最適化", smaregi: "スマレジ連携", ai: "AI機能",
};

// 長いものから順に調べる（/inventory/plan は /inventory より先）
const PATHS: [string, string][] = [
  ["/inventory/plan", "stockplan"], ["/settings/smaregi", "smaregi"], ["/api/bank", "bank"], ["/api/ai", "ai"],
  ["/inventory", "inventory"], ["/purchasing", "inventory"], ["/suppliers", "inventory"], ["/stocktake", "inventory"],
  ["/pos", "pos"], ["/bank", "bank"], ["/cards", "bank"], ["/payments", "payments"], ["/forecast", "forecast"], ["/hr", "hr"], ["/ai", "ai"],
];
export const featureOf = (path: string) => PATHS.find(([p]) => path === p || path.startsWith(p + "/"))?.[1] ?? null;

/** none=ライセンスなし（制限しない） invalid=キーが正しくない */
export type License = { state: "none" | "ok" | "stopped" | "invalid"; reason: string; data: LicensePayload | null };

/** .env のキーと、最後に受け取ったキーのうち新しいほうで判断する */
export function judge(envKey: LicensePayload | null, saved: LicensePayload | null, now: number): License {
  if (!envKey) return { state: "invalid", reason: "ライセンスキーが正しくありません。.env に貼り付けた内容を確認してください", data: null };
  const d = saved && saved.id === envKey.id && saved.iat > envKey.iat ? saved : envKey;
  if (d.status === "suspended") return { state: "stopped", reason: "ご契約が停止中です", data: d };
  if (d.status === "ended") return { state: "stopped", reason: "ご契約が終了しています", data: d };
  if (now >= d.exp) return { state: "stopped", reason: d.status === "trial" ? "お試し期間が終わりました" : "ライセンスの有効期限が切れました", data: d };
  return { state: "ok", reason: "", data: d };
}

/** この操作を止める理由。止めないなら null。停止中も、見る・印刷・書き出しはできる */
export function gate(l: License, path: string, method: string): string | null {
  if (l.state === "none" || path === "/license" || path.startsWith("/license/")) return null;
  if (l.state !== "ok") return method === "GET" || method === "HEAD" ? null : `${l.reason}。いまは見る・書き出すことだけができます`;
  const f = featureOf(path);
  return f && !l.data!.features.includes(f) ? `「${FEATURE_LABEL[f]}」はご契約のプラン（${l.data!.plan}）に含まれていません` : null;
}
