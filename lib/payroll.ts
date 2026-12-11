/**
 * 給与の概算計算（フェーズ1）。
 * 本番運用では、協会けんぽ等の標準報酬月額表と国税庁の源泉徴収税額表（月額表）に置き換える。
 * 料率は RATES に集約し、年度更新はここだけで済むようにしている。
 */
export const RATES = {
  healthIns: 0.05,      // 健康保険（介護なし・本人負担の概算）
  pension: 0.0915,      // 厚生年金（本人負担）
  employmentIns: 0.0055,// 雇用保険（一般の事業・本人負担）
  incomeTaxApprox: 0.03,// 所得税の概算率（税額表の代わり）
  residentTaxApprox: 0.04,
  overtimePremium: 1.25,
  monthlyHours: 160,
};

export type PayInput = { baseSalary: number; commute: number; overtimeMinutes?: number };

export function calcPay(e: PayInput) {
  const hourly = e.baseSalary / RATES.monthlyHours;
  const overtimePay = Math.round(((e.overtimeMinutes ?? 0) / 60) * hourly * RATES.overtimePremium);
  const gross = e.baseSalary + e.commute + overtimePay;
  const insBase = e.baseSalary + overtimePay + e.commute; // 社会保険は通勤手当も報酬に含む
  const healthIns = Math.round(insBase * RATES.healthIns);
  const pension = Math.round(insBase * RATES.pension);
  const employmentIns = Math.round(gross * RATES.employmentIns);
  const taxable = gross - e.commute - healthIns - pension - employmentIns; // 通勤手当は非課税（上限内と仮定）
  const incomeTax = Math.max(0, Math.round(taxable * RATES.incomeTaxApprox));
  const residentTax = Math.round(e.baseSalary * RATES.residentTaxApprox);
  const deductions = healthIns + pension + employmentIns + incomeTax + residentTax;
  return { base: e.baseSalary, commute: e.commute, overtimePay, gross, healthIns, pension, employmentIns, incomeTax, residentTax, deductions, net: gross - deductions };
}

/** 勤怠から残業分（1日8時間超）を集計 */
export function overtimeMinutes(days: { clockIn: Date | null; clockOut: Date | null; breakMin: number }[]) {
  let ot = 0;
  for (const d of days) {
    if (!d.clockIn || !d.clockOut) continue;
    const worked = (d.clockOut.getTime() - d.clockIn.getTime()) / 60000 - d.breakMin;
    if (worked > 480) ot += Math.round(worked - 480);
  }
  return ot;
}
