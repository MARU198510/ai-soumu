import {
  CARE_RATE, CHILD_SUPPORT_FROM, CHILD_SUPPORT_RATE, COMMUTE_NONTAX_LIMIT, EMP_INS, EMP_INS_BEFORE_2026_04, PENSION_RATE,
  healthGrade, insRound, pensionStd, withholdingMonthly2026,
} from "./rates";

export type Emp = {
  baseSalary: number; commute: number; positionAllowance?: number; housingAllowance?: number; familyAllowance?: number; fixedOvertimePay?: number;
  dependents?: number; residentTaxMonthly?: number; stdMonthly?: number | null; birthDate?: Date | null; socialIns?: boolean; employmentInsured?: boolean;
};
export type CompanyPay = { healthRate: number; empInsKind: string; scheduledHours: number };
export type AttendanceDay = { workDate: string; clockIn: Date | null; clockOut: Date | null; breakMin: number };

/** 満年齢（その月の末日時点）。法律上は誕生日の前日に年をとる（4月1日生まれは3月31日）。介護保険は40歳以上65歳未満 */
export function ageAt(birth: Date, ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const end = new Date(Date.UTC(y, m, 0));
  const b = new Date(birth.getTime() + 9 * 3600e3 - 86400e3); // 誕生日の前日
  let age = end.getUTCFullYear() - b.getUTCFullYear();
  if (end.getUTCMonth() < b.getUTCMonth() || (end.getUTCMonth() === b.getUTCMonth() && end.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

/** その月（YYYY-MM）に在籍しているか。翌月以降に入社する人と、前の月までに退職した人を給与から除く */
export function employedIn(e: { hiredOn?: Date | null; leftOn?: Date | null }, ym: string) {
  const m = (d: Date) => new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 7);
  return (!e.hiredOn || m(e.hiredOn) <= ym) && (!e.leftOn || m(e.leftOn) >= ym);
}

const minutesBetween = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));
/** 22:00〜翌5:00 に含まれる分数 */
function lateNight(a: Date, b: Date) {
  let m = 0;
  for (let t = a.getTime(); t < b.getTime(); t += 60000) {
    const h = new Date(t + 9 * 3600e3).getUTCHours();
    if (h >= 22 || h < 5) m++;
  }
  return m;
}

/** 勤怠の集計：日曜を法定休日、1日8時間超を時間外とする */
export function summarize(days: AttendanceDay[]) {
  let workDays = 0, workedMin = 0, overtimeMin = 0, lateNightMin = 0, holidayMin = 0;
  for (const d of days) {
    if (!d.clockIn || !d.clockOut) continue;
    const span = minutesBetween(d.clockIn, d.clockOut);
    const worked = Math.max(0, span - (span > 360 ? d.breakMin : 0));
    const dow = new Date(d.workDate + "T12:00:00+09:00").getUTCDay();
    workDays++; workedMin += worked;
    lateNightMin += lateNight(d.clockIn, d.clockOut);
    if (dow === 0) holidayMin += worked;
    else if (worked > 480) overtimeMin += worked - 480;
  }
  return { workDays, workedMin, overtimeMin, lateNightMin, holidayMin };
}

/** 36協定の判定（一般条項：月45時間、特別条項：月100時間未満・複数月平均80時間） */
export function overtimeAlert(overtimeMin: number, holidayMin: number) {
  const h = (overtimeMin + holidayMin) / 60;
  if (h >= 100) return { level: "ng" as const, text: "月100時間以上（36協定の上限を超えています）" };
  if (h > 80) return { level: "ng" as const, text: "月80時間超（医師による面接指導の対象になり得ます）" };
  if (overtimeMin / 60 > 45) return { level: "warn" as const, text: "月45時間超（特別条項の適用が必要です）" };
  return null;
}

/** 固定的賃金（標準報酬月額の自動判定に使う） */
export const fixedWage = (e: Emp) => e.baseSalary + e.commute + (e.positionAllowance ?? 0) + (e.housingAllowance ?? 0) + (e.familyAllowance ?? 0) + (e.fixedOvertimePay ?? 0);

export function socialInsurance(e: Emp, ym: string, c: CompanyPay, std: number) {
  if (e.socialIns === false) return { healthIns: 0, careIns: 0, childSupport: 0, pension: 0, std: 0 };
  const care = e.birthDate ? (() => { const a = ageAt(e.birthDate!, ym); return a >= 40 && a < 65; })() : false;
  return {
    std,
    healthIns: insRound((std * c.healthRate) / 200),
    careIns: care ? insRound((std * CARE_RATE) / 200) : 0,
    childSupport: ym >= CHILD_SUPPORT_FROM ? insRound((std * CHILD_SUPPORT_RATE) / 200) : 0,
    pension: insRound((pensionStd(std) * PENSION_RATE) / 200),
  };
}

export function employmentInsurance(e: Emp, ym: string, kind: string, wage: number) {
  if (e.employmentInsured === false) return 0;
  const t = (ym >= "2026-04" ? EMP_INS : EMP_INS_BEFORE_2026_04)[kind] ?? EMP_INS["一般"];
  return insRound((wage * t.worker) / 1000);
}

/** 月例給与の計算 */
export function calcMonthly(e: Emp, ym: string, c: CompanyPay, att: ReturnType<typeof summarize>, absenceDays = 0) {
  const allowances = (e.positionAllowance ?? 0) + (e.housingAllowance ?? 0) + (e.familyAllowance ?? 0);
  // 割増賃金の基礎：家族・通勤・住宅手当は除く
  const hourly = (e.baseSalary + (e.positionAllowance ?? 0)) / (c.scheduledHours || 160);
  const otNormal = Math.min(att.overtimeMin, 3600), otOver60 = Math.max(0, att.overtimeMin - 3600);
  const computedOt = Math.round(hourly * ((otNormal / 60) * 1.25 + (otOver60 / 60) * 1.5 + (att.holidayMin / 60) * 1.35 + (att.lateNightMin / 60) * 0.25));
  const fixedOt = e.fixedOvertimePay ?? 0;
  const overtimePay = fixedOt + Math.max(0, computedOt - fixedOt);
  const absenceDeduct = Math.round(((e.baseSalary + (e.positionAllowance ?? 0)) / 21) * absenceDays);
  const gross = e.baseSalary + allowances + e.commute + overtimePay - absenceDeduct;
  const std = e.stdMonthly ?? healthGrade(fixedWage(e)).std;
  const si = socialInsurance(e, ym, c, std);
  const employmentIns = employmentInsurance(e, ym, c.empInsKind, gross);
  const nonTaxCommute = Math.min(e.commute, COMMUTE_NONTAX_LIMIT);
  const siTotal = si.healthIns + si.careIns + si.childSupport + si.pension + employmentIns;
  const incomeTax = withholdingMonthly2026(gross - nonTaxCommute - siTotal, e.dependents ?? 0);
  const residentTax = e.residentTaxMonthly ?? 0;
  const deductions = siTotal + incomeTax + residentTax;
  return {
    base: e.baseSalary, commute: e.commute, allowances, overtimePay, absenceDeduct, gross, stdMonthly: si.std,
    overtimeMin: att.overtimeMin, lateNightMin: att.lateNightMin, holidayMin: att.holidayMin, workDays: att.workDays,
    healthIns: si.healthIns, careIns: si.careIns, childSupport: si.childSupport, pension: si.pension, employmentIns, incomeTax, residentTax, deductions, net: gross - deductions,
  };
}

/** 賞与の計算。源泉税は「前月の給与がない・賞与が前月給与の10倍超」の場合の方法（月額表で6分の1換算）を使う */
export function calcBonus(e: Emp, ym: string, c: CompanyPay, amount: number, prevMonthTaxable: number, healthYearToDate = 0) {
  const stdBonus = Math.floor(amount / 1000) * 1000;
  const healthBase = Math.max(0, Math.min(stdBonus, 5730000 - healthYearToDate)); // 健保は年度累計573万円まで
  const pensionBase = Math.min(stdBonus, 1500000); // 厚年は1回150万円まで
  const care = e.birthDate ? (() => { const a = ageAt(e.birthDate!, ym); return a >= 40 && a < 65; })() : false;
  const si = e.socialIns === false ? { h: 0, ca: 0, ch: 0, p: 0 } : {
    h: insRound((healthBase * c.healthRate) / 200),
    ca: care ? insRound((healthBase * CARE_RATE) / 200) : 0,
    ch: ym >= "2026-04" ? insRound((healthBase * CHILD_SUPPORT_RATE) / 200) : 0,
    p: insRound((pensionBase * PENSION_RATE) / 200),
  };
  const employmentIns = employmentInsurance(e, ym, c.empInsKind, amount);
  const siTotal = si.h + si.ca + si.ch + si.p + employmentIns;
  const after = amount - siTotal;
  const n = e.dependents ?? 0;
  const incomeTax = Math.max(0, (withholdingMonthly2026(prevMonthTaxable + after / 6, n) - withholdingMonthly2026(prevMonthTaxable, n)) * 6);
  const deductions = siTotal + incomeTax;
  return { amount, stdBonus, healthIns: si.h, careIns: si.ca, childSupport: si.ch, pension: si.p, employmentIns, incomeTax, deductions, net: amount - deductions };
}

/** 年次有給休暇の付与日数（通常の労働者）。勤続月数から */
export function leaveDaysFor(monthsOfService: number) {
  const table: [number, number][] = [[6, 10], [18, 11], [30, 12], [42, 14], [54, 16], [66, 18], [78, 20]];
  let d = 0;
  for (const [m, days] of table) if (monthsOfService >= m) d = days;
  return d;
}
