import { test } from "node:test";
import assert from "node:assert/strict";
import { avgDays, cashAlerts, cashPlan, forecastSales, seasonalIndex } from "./forecast";

test("売上予測：データなし・少ないとき", () => {
  assert.equal(forecastSales([], 3).method, "データ不足");
  const f = forecastSales([100, 200, 300], 2);
  assert.equal(f.method, "平均");
  assert.deepEqual(f.points.map((p) => p.value), [200, 200]);
  assert.ok(f.points[0].low < 200 && f.points[0].high > 200);
});

test("売上予測：右肩上がりなら上向き、幅は先ほど広い", () => {
  const f = forecastSales([100, 110, 120, 130, 140, 150, 160, 170], 4);
  assert.equal(f.method, "傾向");
  assert.ok(f.points[0].value > 165 && f.points[0].value < 185, String(f.points[0].value));
  assert.ok(f.points[3].value > f.points[0].value);
  assert.ok(f.trend > 0);
  const w = f.points.map((p) => p.high - p.low);
  assert.ok(w[3] >= w[0]);
});

test("売上予測：マイナスにはならない", () => {
  const f = forecastSales([500, 400, 300, 200, 100, 50], 6);
  for (const p of f.points) assert.ok(p.value >= 0 && p.low >= 0);
});

test("季節性：12月が毎年高いと12月の予測が高い", () => {
  const xs: number[] = [];
  for (let y = 0; y < 3; y++) for (let m = 1; m <= 12; m++) xs.push(m === 12 ? 200 : 100);
  const s = seasonalIndex(xs, 1);
  assert.ok(s[11] > 1.5 && s[0] < 1);
  const f = forecastSales(xs, 12, 1); // 翌年1月〜12月
  assert.equal(f.method, "季節性あり");
  assert.ok(f.points[11].value > f.points[0].value * 1.5);
});

test("資金繰り：残高の計算と仕入・入金のずれ", () => {
  const months = [0, 1, 2].map((i) => ({ key: `2027-0${i + 1}`, label: `${i + 1}月` }));
  const rows = cashPlan({
    months, openingCash: 1000, receivables: [100, 0, 0], pipeline: [0, 50, 0], payables: [0, 30, 0], bonus: [0, 0, 0],
    salesForecast: [0, 1000, 1000], posShare: 0.5, collectLagMonths: 1, costRatio: 0.5, scheduledPurchases: [0, 0, 0],
    payroll: [0, 200, 200], fixedMonthly: 100, otherIn: [0, 0, 0], otherOut: [0, 0, 500], taxRate: 10,
  });
  // 1月：+100
  assert.equal(rows[0].closing, 1100);
  // 2月：レジ分 550 入金、請求書分は3月。仕入は売上0の翌月なので0。給与200、固定費100、買掛30、受注50
  assert.equal(rows[1].inflows.forecastSales, 550);
  assert.equal(rows[1].outflows.purchases, 0);
  assert.equal(rows[1].closing, 1100 + 550 + 50 - 30 - 200 - 100);
  // 3月：レジ550＋2月の請求書分550、仕入 1000×0.5×1.1=550
  assert.equal(rows[2].inflows.forecastSales, 1100);
  assert.equal(rows[2].outflows.purchases, 550);
  assert.equal(rows[2].opening, rows[1].closing);
  const a = cashAlerts(rows, 2000);
  assert.equal(a.shortage, null);
  assert.ok(a.belowSafety);
  assert.equal(cashAlerts(rows, 0).belowSafety, null);
});

test("資金繰り：足りなくなる月を見つける", () => {
  const months = [0, 1].map((i) => ({ key: `k${i}`, label: `${i}` }));
  const rows = cashPlan({ months, openingCash: 100, receivables: [], pipeline: [], payables: [], bonus: [], salesForecast: [], posShare: 0, collectLagMonths: 1, costRatio: 0, scheduledPurchases: [], payroll: [0, 300], fixedMonthly: 0, otherIn: [], otherOut: [] });
  assert.equal(cashAlerts(rows, 0).shortage?.label, "1");
});

test("平均日数", () => {
  assert.equal(avgDays([], 30), 30);
  assert.equal(avgDays([{ from: new Date("2026-01-01"), to: new Date("2026-01-21") }], 30), 20);
});

import { planItem, weeklyDemand } from "./stock-plan";

test("在庫の最適化：発注点と発注数", () => {
  // 毎週14個（1日2個）、ばらつきなし、納期7日、30日分
  const p = planItem({ stock: 10, onOrder: 0, reorderAt: 5, weekly: Array(12).fill(14), leadDays: 7, coverDays: 30, z: 1.6449 });
  assert.equal(p.daily, 2);
  assert.equal(p.safety, 0);
  assert.equal(p.reorderPoint, 14);
  assert.equal(p.orderQty, 2 * 37 - 10);
  assert.equal(p.daysLeft, 5);
  assert.equal(p.status, "発注どき");
  // 発注中があれば重ねて頼まない
  assert.equal(planItem({ stock: 10, onOrder: 64, reorderAt: 5, weekly: Array(12).fill(14), leadDays: 7, coverDays: 30, z: 1.6449 }).orderQty, 0);
});

test("在庫の最適化：ばらつきが大きいと安全在庫が増える", () => {
  const even = planItem({ stock: 100, onOrder: 0, reorderAt: 0, weekly: Array(12).fill(10), leadDays: 7, coverDays: 30, z: 1.6449 });
  const bumpy = planItem({ stock: 100, onOrder: 0, reorderAt: 0, weekly: [0, 20, 0, 20, 0, 20, 0, 20, 0, 20, 0, 20], leadDays: 7, coverDays: 30, z: 1.6449 });
  assert.equal(even.daily, bumpy.daily);
  assert.ok(bumpy.safety > even.safety);
});

test("在庫の最適化：欠品・多すぎ・動きなし", () => {
  const w = Array(12).fill(7);
  assert.equal(planItem({ stock: 0, onOrder: 0, reorderAt: 0, weekly: w, leadDays: 7, coverDays: 30, z: 1.6 }).status, "欠品");
  const ex = planItem({ stock: 500, onOrder: 0, reorderAt: 0, weekly: w, leadDays: 7, coverDays: 30, z: 1.6 });
  assert.equal(ex.status, "多すぎ");
  assert.equal(ex.excess, 500 - 37 * 2);
  const idle = planItem({ stock: 8, onOrder: 0, reorderAt: 3, weekly: Array(12).fill(0), leadDays: 7, coverDays: 30, z: 1.6 });
  assert.equal(idle.status, "動きなし");
  assert.equal(idle.orderQty, 0);
});

test("在庫の最適化：週ごとの販売数（取消は差し引く）", () => {
  const now = new Date("2026-12-14T00:00:00Z");
  const d = (days: number) => new Date(now.getTime() - days * 86400000);
  const w = weeklyDemand([
    { kind: "出庫", qty: -5, createdAt: d(1) },
    { kind: "レジ販売", qty: -2, createdAt: d(2) },
    { kind: "レジ取消", qty: 1, createdAt: d(2) },
    { kind: "入庫", qty: 50, createdAt: d(3) },
    { kind: "出庫", qty: -3, createdAt: d(80) },
    { kind: "出庫", qty: -9, createdAt: d(200) },
  ], now);
  assert.equal(w.length, 12);
  assert.equal(w[11], 6);
  assert.equal(w[0], 3);
  assert.equal(w.reduce((a, b) => a + b, 0), 9);
});
