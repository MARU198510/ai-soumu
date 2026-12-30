import { test } from "node:test";
import assert from "node:assert/strict";
import { calcMonthly, calcBonus, summarize, overtimeAlert, leaveDaysFor, ageAt, employedIn } from "./payroll";
import { healthGrade, insRound, withholdingMonthly2026, annualTax, employmentIncome, basicDeduction } from "./rates";
import { calcTotals, isPastDue } from "./format";
import { movingAverage } from "./stock";
import { posTotals, taxIncluded } from "./inventory-ops";

const C = { healthRate: 9.85, empInsKind: "一般", scheduledHours: 160 };
const none = { workDays: 20, workedMin: 9600, overtimeMin: 0, lateNightMin: 0, holidayMin: 0 };

test("標準報酬月額の等級", () => {
  assert.deepEqual(healthGrade(300000), { grade: 22, std: 300000 });
  assert.equal(healthGrade(309999).std, 300000);
  assert.equal(healthGrade(310000).std, 320000);
  assert.equal(healthGrade(50000).std, 58000);
  assert.equal(healthGrade(2000000).std, 1390000);
});

test("50銭以下切り捨て・超は切り上げ", () => {
  assert.equal(insRound(100.5), 100);
  assert.equal(insRound(100.51), 101);
});

test("源泉所得税 電算機特例（令和8年分）国税庁の例：30万円・扶養1人で6,300円", () => {
  assert.equal(withholdingMonthly2026(300000, 1), 6300);
  assert.equal(withholdingMonthly2026(100000, 0), 0);
});

test("月例給与：東京・30歳・基本給30万・通勤1万", () => {
  const p = calcMonthly({ baseSalary: 300000, commute: 10000, birthDate: new Date("1996-05-01") }, "2026-12", C, none);
  assert.equal(p.stdMonthly, 320000); // 31万 → 32万の等級
  assert.equal(p.healthIns, 15760);   // 320000*9.85%/2
  assert.equal(p.careIns, 0);
  assert.equal(p.childSupport, 368);  // 320000*0.23%/2
  assert.equal(p.pension, 29280);     // 320000*18.3%/2
  assert.equal(p.employmentIns, 1550);// 310000*5/1000
  assert.equal(p.net, p.gross - p.deductions);
  assert.ok(p.incomeTax > 0);
});

test("介護保険は40〜64歳", () => {
  assert.equal(ageAt(new Date("1980-01-15T00:00:00+09:00"), "2026-12"), 46);
  const p = calcMonthly({ baseSalary: 300000, commute: 0, birthDate: new Date("1980-01-15T00:00:00+09:00") }, "2026-12", C, none);
  assert.equal(p.careIns, 2430); // 300000*1.62%/2
});

test("勤怠の集計と36協定", () => {
  const d = (date: string, a: string, b: string) => ({ workDate: date, clockIn: new Date(`${date}T${a}:00+09:00`), clockOut: new Date(`${b}+09:00`), breakMin: 60 });
  const s = summarize([d("2026-12-01", "09:00", "2026-12-01T20:30:00"), d("2026-12-06", "10:00", "2026-12-06T15:00:00"), d("2026-12-02", "13:00", "2026-12-02T23:00:00")]);
  assert.equal(s.overtimeMin, 150 + 60);
  assert.equal(s.holidayMin, 300);
  assert.equal(s.lateNightMin, 60);
  assert.equal(overtimeAlert(46 * 60, 0)?.level, "warn");
  assert.equal(overtimeAlert(81 * 60, 0)?.level, "ng");
});

test("賞与", () => {
  const b = calcBonus({ baseSalary: 300000, commute: 0 }, "2026-12", C, 600500, 250000);
  assert.equal(b.stdBonus, 600000);
  assert.equal(b.net, b.amount - b.deductions);
  assert.ok(b.incomeTax > 0);
});

test("有給の付与日数", () => {
  assert.equal(leaveDaysFor(5), 0);
  assert.equal(leaveDaysFor(6), 10);
  assert.equal(leaveDaysFor(100), 20);
});

test("年末調整の計算式", () => {
  assert.equal(employmentIncome(4000000), 2760000);
  assert.equal(basicDeduction(2760000), 880000);
  assert.equal(annualTax(1950000), 99500);
});

test("消費税は税率ごとに合計してから切り捨て", () => {
  const t = calcTotals([{ qty: 3, unitPrice: 333, taxRate: 10 }, { qty: 1, unitPrice: 105, taxRate: 8 }]);
  assert.equal(t.tax, 99 + 8);
});
test("移動平均単価", () => { assert.equal(movingAverage(10, 100, 10, 200), 150); });
test("レジは税込価格から内税を逆算", () => {
  assert.equal(taxIncluded(48000), 52800);
  const t = posTotals([{ qty: 1, unitPrice: 52800 }, { qty: 2, unitPrice: 1100 }]);
  assert.equal(t.tax, 5000);
});

test("年齢は誕生日の前日に上がる（1日生まれは前の月から介護保険の対象）", () => {
  const b = (s: string) => new Date(s + "T00:00:00+09:00");
  assert.equal(ageAt(b("1986-04-01"), "2026-03"), 40);
  assert.equal(ageAt(b("1986-04-02"), "2026-03"), 39);
  assert.equal(ageAt(b("1986-04-02"), "2026-04"), 40);
  assert.equal(ageAt(b("1986-01-01"), "2025-12"), 40);
  assert.equal(ageAt(b("1986-03-31"), "2026-03"), 40);
});

test("給与の対象は、その月に在籍している人だけ", () => {
  const d = (s: string) => new Date(s + "T00:00:00+09:00");
  assert.equal(employedIn({}, "2026-12"), true);
  assert.equal(employedIn({ hiredOn: d("2027-01-01") }, "2026-12"), false);
  assert.equal(employedIn({ leftOn: d("2026-12-01") }, "2026-12"), true);
  assert.equal(employedIn({ leftOn: d("2026-11-30") }, "2026-12"), false);
});

test("請求の期限は、当日のうちは過ぎていない", () => {
  const due = new Date("2026-12-30T09:00:00+09:00");
  assert.equal(isPastDue(due, new Date("2026-12-30T23:59:00+09:00")), false);
  assert.equal(isPastDue(due, new Date("2026-12-31T00:00:00+09:00")), true);
});
