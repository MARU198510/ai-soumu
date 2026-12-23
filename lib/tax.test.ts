import test from "node:test";
import assert from "node:assert/strict";
import { posTotals, saleRate, splitByRate, taxIncluded, taxOnNet } from "./tax";

test("内税は税率ごとに合計してから切り捨て", () => {
  const t = posTotals([{ qty: 1, unitPrice: 1100, taxRate: 10 }, { qty: 3, unitPrice: 107, taxRate: 8 }, { qty: 1, unitPrice: 199, taxRate: 8 }]);
  assert.deepEqual(t.byRate, [{ rate: 10, total: 1100, tax: 100, net: 1000 }, { rate: 8, total: 520, tax: 38, net: 482 }]);
  assert.deepEqual([t.total, t.tax, t.subtotal], [1620, 138, 1482]);
  assert.equal(taxIncluded(1200, 8), 1296);
});

test("税率ごとの内訳は合計と税額が合うときだけ", () => {
  const lines = [{ qty: 1, unitPrice: 1100, taxRate: 10 }, { qty: 1, unitPrice: 1080, taxRate: 8 }];
  assert.equal(splitByRate(lines, 2180, 180)?.length, 2);
  assert.equal(splitByRate(lines, 2080, 171), null); // 値引きあり
  const swap = [{ qty: 1, unitPrice: 2200, taxRate: 10 }, { qty: -1, unitPrice: 1080, taxRate: 8 }]; // 交換（売上と返品が混在）
  assert.equal(splitByRate(swap, 1120, 120), null);
});

test("税抜からの消費税も税率ごと", () => {
  const t = taxOnNet([{ amount: 999, taxRate: 10 }, { amount: 105, taxRate: 8 }, { amount: 105, taxRate: 8 }]);
  assert.deepEqual(t.byRate, [{ rate: 10, amount: 999, tax: 99 }, { rate: 8, amount: 210, tax: 16 }]);
  assert.equal(t.total, 1324);
});

test("店内飲食は軽減税率の商品だけ10%になる", () => {
  assert.deepEqual([saleRate(8, false), saleRate(8, true), saleRate(10, true)], [8, 10, 10]);
  assert.equal(taxIncluded(1200, saleRate(8, true)), 1320);
});
