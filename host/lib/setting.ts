import { db, type Tx } from "./db";
import { newKeyPair } from "./license-sign";

/** 運営の設定。最初に呼ばれたときに署名鍵を作る */
export async function getSetting(tx: Tx = db) {
  const s = await tx.setting.findUnique({ where: { id: "main" } });
  if (s) return s;
  await tx.setting.createMany({ data: [{ id: "main", ...newKeyPair() }], skipDuplicates: true });
  return tx.setting.findUniqueOrThrow({ where: { id: "main" } });
}

const ALL = ["inventory", "pos", "forecast", "bank", "payments"];
/** 価格説明書（案）のプラン構成。料金は未定のため空にしておく */
const PLANS = [
  { code: "LIGHT", name: "ライト", sort: 1, target: "従業員がいない、または給与を別の方法で計算する会社", maxAdmins: 2, maxEmployees: 0, maxWarehouses: 1, aiMonthly: 0, features: ALL, support: "メール" },
  { code: "STANDARD", name: "スタンダード", sort: 2, target: "従業員がいる小規模な会社・店舗", maxAdmins: 3, maxEmployees: 20, maxWarehouses: 3, aiMonthly: 0, features: [...ALL, "hr", "stockplan"], support: "メール・電話" },
  { code: "PRO", name: "プロ", sort: 3, target: "複数店舗や倉庫を持ち、AIを使いたい会社", maxAdmins: 5, maxEmployees: 50, maxWarehouses: null, aiMonthly: 300, features: [...ALL, "hr", "stockplan", "smaregi", "ai"], support: "メール・電話・オンライン相談（月2回）" },
];
const OPTIONS = [
  { code: "AI", name: "AI機能", sort: 1, feature: "ai", addAi: 300 },
  { code: "AI_ADD", name: "AIの追加利用（300回）", sort: 2, addAi: 300 },
  { code: "SMAREGI", name: "スマレジ連携", sort: 3, feature: "smaregi" },
  { code: "ADMIN_ADD", name: "会社アカウントの追加（1名）", sort: 4, addAdmins: 1 },
  { code: "EMP_ADD", name: "従業員の追加（1名）", sort: 5, addEmployees: 1 },
];
export async function initMaster(tx: Tx = db) {
  await getSetting(tx);
  await tx.plan.createMany({ data: PLANS, skipDuplicates: true });
  await tx.option.createMany({ data: OPTIONS, skipDuplicates: true });
}
