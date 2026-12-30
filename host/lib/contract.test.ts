import test from "node:test";
import assert from "node:assert/strict";
import { billLines, billsIn, billTotals, buildPayload, dueDate, effective, monthlyValue, periodTitle, type TenantLike } from "./contract";
import { newKeyPair, signLicense } from "./license-sign";
import { compareVersion, readLicense } from "../../lib/license-token";
import { readFileSync } from "node:fs";

const d = (s: string) => new Date(`${s}T00:00:00+09:00`);
const plan = { name: "スタンダード", priceMonthly: 1000, priceYearly: 10000, maxAdmins: 3, maxEmployees: 20, maxWarehouses: 3, aiMonthly: 0, features: ["pos", "hr"] };
const ai = { name: "AI機能", priceMonthly: 500, priceYearly: null, feature: "ai", addAi: 300, addAdmins: 0, addEmployees: 0 };
const base: TenantLike = { id: "t1", code: "C-0001", name: "テスト商店", status: "ACTIVE", cycle: "MONTHLY", trialEnd: null, billFrom: d("2027-01-15"), endDate: null, priceOverride: null, licVersion: 1, plan, options: [] };

test("期限の日は終わりまで使え、翌日から終了になる", () => {
  const t = { ...base, status: "TRIAL" as const, trialEnd: d("2027-01-10") };
  assert.equal(effective(t, new Date("2027-01-10T23:59:00+09:00")), "TRIAL");
  assert.equal(effective(t, new Date("2027-01-11T00:00:00+09:00")), "TRIAL_OVER");
  assert.equal(effective({ ...base, endDate: d("2027-01-10") }, d("2027-01-11")), "ENDED");
});

test("署名したライセンスをAI総務本体の検証コードで読め、書き換えると無効になる", () => {
  const k = newKeyPair(), now = d("2027-01-01");
  const tok = signLicense(buildPayload({ ...base, options: [{ qty: 2, option: ai }] }, d("2027-02-01"), { trialAi: 50 }, now), k.privateKey);
  const p = readLicense(tok, k.publicKey)!;
  assert.equal(p.name, "テスト商店");
  assert.deepEqual(p.features, ["pos", "hr", "ai"]);
  assert.equal(p.limits.ai, 600);
  assert.equal(p.exp, d("2027-02-01").getTime());
  const [a, , c] = tok.split(".");
  const forged = `${a}.${Buffer.from(JSON.stringify({ ...p, exp: 9e12 })).toString("base64url")}.${c}`;
  assert.equal(readLicense(forged, k.publicKey), null);
  assert.equal(readLicense(tok, newKeyPair().publicKey), null);
  assert.equal(readLicense("", k.publicKey), null);
});

test("ライセンスの期限は、お試し・解約日を越えない。お試しのAIは回数を絞る", () => {
  const now = d("2027-01-01"), far = d("2028-01-01");
  const t = buildPayload({ ...base, status: "TRIAL", trialEnd: d("2027-01-30"), plan: { ...plan, aiMonthly: 300 } }, far, { trialAi: 50 }, now);
  assert.equal(t.exp, d("2027-01-31").getTime());
  assert.equal(t.limits.ai, 50);
  assert.equal(buildPayload({ ...base, endDate: d("2027-03-31") }, far, { trialAi: 50 }, now).exp, d("2027-04-01").getTime());
  assert.equal(buildPayload({ ...base, status: "SUSPENDED" }, far, { trialAi: 50 }, now).status, "suspended");
});

test("請求する月：開始前・解約後・お試し・停止は請求しない。年払いは12か月ごと", () => {
  assert.equal(billsIn(base, "2026-12"), false);
  assert.equal(billsIn(base, "2027-01"), true);
  assert.equal(billsIn({ ...base, endDate: d("2027-02-28") }, "2027-02"), true);
  assert.equal(billsIn({ ...base, endDate: d("2027-02-28") }, "2027-03"), false);
  assert.equal(billsIn({ ...base, status: "TRIAL" }, "2027-02"), false);
  assert.equal(billsIn({ ...base, status: "SUSPENDED" }, "2027-02"), false);
  const y = { ...base, cycle: "YEARLY" as const };
  assert.deepEqual(["2027-01", "2027-02", "2028-01"].map((m) => billsIn(y, m)), [true, false, true]);
});

test("料金が未設定なら請求に含めず、名前を知らせる", () => {
  const t = { ...base, cycle: "YEARLY" as const, options: [{ qty: 1, option: ai }] };
  assert.deepEqual(billLines(t).missing, ["オプション AI機能"]);
  assert.equal(monthlyValue(t), null);
  assert.equal(monthlyValue({ ...base, options: [{ qty: 2, option: ai }] }), 2000);
  assert.equal(monthlyValue({ ...base, cycle: "YEARLY", priceOverride: 12000 }), 1000);
  assert.equal(billLines({ ...base, priceOverride: 0 }).missing.length, 0);
});

test("消費税は合計に対して1回だけ切り捨て、期間と支払期限", () => {
  assert.deepEqual(billTotals([{ qty: 1, unitPrice: 105 }, { qty: 1, unitPrice: 104 }]), { subtotal: 209, tax: 20, total: 229 });
  assert.equal(periodTitle("YEARLY", "2027-04"), "2027年4月〜2028年3月分");
  assert.equal(periodTitle("YEARLY", "2027-01"), "2027年1月〜2027年12月分");
  assert.equal(dueDate("2027-03", d("2027-02-01")).getTime(), d("2027-02-28").getTime());
  assert.equal(dueDate("2027-03", d("2027-02-25")).getTime(), d("2027-03-11").getTime());
});

test("版の比較", () => {
  assert.ok(compareVersion("0.10.0", "0.9.9") > 0);
  assert.equal(compareVersion("1.0", "1.0.0"), 0);
});

test("本体と運営管理のライセンス検証コードが同じ", () => {
  assert.equal(readFileSync("lib/license-token.ts", "utf8"), readFileSync("../lib/license-token.ts", "utf8"));
});
