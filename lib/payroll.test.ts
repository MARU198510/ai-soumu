import { test } from "node:test";
import assert from "node:assert/strict";
import { calcPay, overtimeMinutes } from "./payroll";
import { calcTotals } from "./format";

test("差引支給額 = 総支給 - 控除合計", () => {
  const p = calcPay({ baseSalary: 300000, commute: 10000 });
  assert.equal(p.gross, 310000);
  assert.equal(p.net, p.gross - p.deductions);
  assert.ok(p.incomeTax >= 0);
});

test("残業は1日8時間を超えた分だけ数える", () => {
  const d = (h1: string, h2: string) => ({ clockIn: new Date(`2026-12-01T${h1}:00+09:00`), clockOut: new Date(`2026-12-01T${h2}:00+09:00`), breakMin: 60 });
  assert.equal(overtimeMinutes([d("09:00", "18:00")]), 0);
  assert.equal(overtimeMinutes([d("09:00", "20:30")]), 150);
});

test("消費税は税率ごとに合計してから切り捨て", () => {
  const t = calcTotals([{ qty: 3, unitPrice: 333, taxRate: 10 }, { qty: 1, unitPrice: 105, taxRate: 8 }]);
  assert.equal(t.subtotal, 1104);
  assert.equal(t.tax, 99 + 8);
});

import { movingAverage } from "./stock";
import { posTotals, taxIncluded } from "./inventory-ops";
test("移動平均単価", () => {
  assert.equal(movingAverage(10, 100, 10, 200), 150);
  assert.equal(movingAverage(0, 100, 5, 120), 120);
});
test("レジは税込価格から内税を逆算", () => {
  assert.equal(taxIncluded(48000), 52800);
  const t = posTotals([{ qty: 1, unitPrice: 52800 }, { qty: 2, unitPrice: 1100 }]);
  assert.equal(t.total, 55000); assert.equal(t.tax, 5000); assert.equal(t.subtotal, 50000);
});
