import test from "node:test";
import assert from "node:assert/strict";
import { encode, payConfig } from "./client";
import { feeLines, feeTaxOf, linkParams, methodsFor, splitRefund } from "./rules";
import { posTotals } from "../tax";

const sum = (l: { debit?: number; credit?: number }[], k: "debit" | "credit") => l.reduce((a, x) => a + (x[k] ?? 0), 0);

test("手数料は支払手数料と仮払消費税に分け、貸借が合う", () => {
  const tax = feeTaxOf({ fee_details: [{ type: "stripe_fee", amount: 3600 }, { type: "tax", amount: 360 }] });
  const l = feeLines(3960, tax);
  assert.deepEqual(l.map((x) => [x.code, x.debit ?? 0, x.credit ?? 0]), [["661", 3600, 0], ["151", 360, 0], ["135", 0, 3960]]);
  const back = feeLines(-110, -10);
  assert.equal(sum(back, "debit"), 110);
  assert.equal(sum(back, "credit"), 110);
  assert.deepEqual(feeLines(0, 0), []);
});

test("一部返金は税率ごとに分けても合計が返金額と一致する", () => {
  const { byRate } = posTotals([{ qty: 1, unitPrice: 1100, taxRate: 10 }, { qty: 3, unitPrice: 333, taxRate: 8 }]);
  for (const refund of [1, 7, 500, 1234, 2098]) {
    const r = splitRefund(byRate, refund);
    assert.equal(r.reduce((a, x) => a + x.net + x.tax, 0), refund);
    assert.ok(r.every((x) => x.net >= 0 && x.tax >= 0));
  }
});

test("支払い方法は金額の上限と用途で決まる", () => {
  const on = { konbini: true, paypay: true };
  assert.deepEqual(methodsFor("invoice", 300_000, on), ["card", "konbini"]);
  assert.deepEqual(methodsFor("invoice", 300_001, on), ["card"]);
  assert.deepEqual(methodsFor("pos", 500, on), ["card", "paypay"]);
  assert.deepEqual(methodsFor("pos", 500, { konbini: true, paypay: false }), ["card"]);
});

test("Stripe の形式に変換する", () => {
  const e = encode(linkParams({ id: "p1", name: "請求書 INV-1", amount: 1100, methods: ["card", "konbini"], thanks: "ok" }));
  assert.equal(e.get("line_items[0][price_data][unit_amount]"), "1100");
  assert.equal(e.get("payment_method_types[1]"), "konbini");
  assert.equal(e.get("restrictions[completed_sessions][limit]"), "1");
  assert.equal(e.get("payment_intent_data[metadata][ai_soumu_payment]"), "p1");
});

test("キーの種類で本番とテストを見分ける", () => {
  const old = { k: process.env.STRIPE_SECRET_KEY, b: process.env.STRIPE_API_BASE };
  delete process.env.STRIPE_API_BASE;
  process.env.STRIPE_SECRET_KEY = "rk_test_x"; assert.equal(payConfig()?.env, "テスト");
  process.env.STRIPE_SECRET_KEY = "rk_live_x"; assert.equal(payConfig()?.livemode, true);
  process.env.STRIPE_SECRET_KEY = ""; assert.equal(payConfig(), null);
  if (old.k !== undefined) process.env.STRIPE_SECRET_KEY = old.k; else delete process.env.STRIPE_SECRET_KEY;
  if (old.b !== undefined) process.env.STRIPE_API_BASE = old.b;
});
