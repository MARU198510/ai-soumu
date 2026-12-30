import { db, lockRow } from "./db";
import { ACC, postJournal } from "./accounts";
import { OpError } from "./errors";
import { addDays, ymd } from "./format";
import { calcBonus, leaveDaysFor } from "./payroll";
import { annualTax, basicDeduction, employmentIncome } from "./rates";

const companyPay = async (companyId: string) => {
  const co = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  return { healthRate: Number(co.healthRate), empInsKind: co.empInsKind, scheduledHours: co.scheduledHours };
};

/* ───── 賞与 ───── */
export async function previewBonus(companyId: string, paidOn: Date, amounts: Record<string, number>) {
  const cp = await companyPay(companyId);
  const ym = ymd(paidOn).slice(0, 7);
  const fyStart = (() => { const [y, m] = ym.split("-").map(Number); return new Date(`${m >= 4 ? y : y - 1}-04-01T00:00:00+09:00`); })();
  const emps = await db.employee.findMany({ where: { companyId, id: { in: Object.keys(amounts) } }, include: { payslips: { include: { run: true }, orderBy: { run: { yearMonth: "desc" } }, take: 1 }, bonusSlips: { where: { run: { paidOn: { gte: fyStart } } } } } });
  return emps.filter((e) => amounts[e.id] > 0).map((e) => {
    const last = e.payslips[0];
    const prevTaxable = last ? last.gross - Math.min(last.commute, 150000) - (last.healthIns + last.careIns + last.childSupport + last.pension + last.employmentIns) : 0;
    const ytd = e.bonusSlips.reduce((a, b) => a + b.stdBonus, 0);
    return { employee: e, ...calcBonus(e, ym, cp, amounts[e.id], prevTaxable, ytd) };
  });
}

export async function confirmBonus(companyId: string, name: string, paidOn: Date, amounts: Record<string, number>) {
  const rows = await previewBonus(companyId, paidOn, amounts);
  if (!rows.length) throw new OpError("賞与額を1人以上入力してください");
  return db.$transaction(async (tx) => {
    // 確定ボタンの2度押しで同じ賞与が二重に支給・仕訳されないようにする
    await lockRow(tx, "Company", companyId);
    if (await tx.bonusRun.findFirst({ where: { companyId, name, paidOn } })) throw new OpError(`「${name}」（同じ支給日）はすでに確定しています`);
    const run = await tx.bonusRun.create({ data: { companyId, name, paidOn } });
    let gross = 0, ded = 0, employer = 0;
    for (const r of rows) {
      const { employee, ...b } = r;
      await tx.bonusSlip.create({ data: { runId: run.id, employeeId: employee.id, amount: b.amount, stdBonus: b.stdBonus, healthIns: b.healthIns, careIns: b.careIns, childSupport: b.childSupport, pension: b.pension, employmentIns: b.employmentIns, incomeTax: b.incomeTax, deductions: b.deductions, net: b.net } });
      gross += b.amount; ded += b.deductions; employer += b.healthIns + b.careIns + b.childSupport + b.pension;
    }
    await postJournal(tx, companyId, { date: paidOn, memo: `${name} 賞与支給`, source: "賞与", sourceRef: run.id, lines: [{ code: "613", debit: gross }, { code: ACC.withheld, credit: ded }, { code: ACC.cash, credit: gross - ded }] });
    if (employer) await postJournal(tx, companyId, { date: paidOn, memo: `${name} 賞与の社会保険料（会社負担）`, source: "賞与", sourceRef: run.id, lines: [{ code: "612", debit: employer }, { code: ACC.accrued, credit: employer }] });
    return run;
  });
}

/* ───── 有給休暇 ───── */
const monthsBetween = (a: Date, b: Date) => {
  const x = new Date(a.getTime() + 9 * 3600e3), y = new Date(b.getTime() + 9 * 3600e3);
  return (y.getUTCFullYear() - x.getUTCFullYear()) * 12 + (y.getUTCMonth() - x.getUTCMonth()) - (y.getUTCDate() < x.getUTCDate() ? 1 : 0);
};
/** 入社日から、今日までに到来した付与日について未付与のものを付与する */
export async function grantDueLeave(companyId: string, today = new Date()) {
  const emps = await db.employee.findMany({ where: { companyId, active: true, hiredOn: { not: null } }, include: { leaveGrants: true } });
  let count = 0;
  for (const e of emps) {
    for (let k = 0; ; k++) {
      const months = 6 + 12 * k;
      const on = new Date(e.hiredOn!.getTime());
      const d = new Date(on.getTime() + 9 * 3600e3), day = d.getUTCDate(); d.setUTCMonth(d.getUTCMonth() + months);
      if (d.getUTCDate() !== day) d.setUTCDate(1); // 応当日がない月（8月31日入社の2月など）は、月末で満了するので翌月1日
      const grantedOn = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 9 * 3600e3);
      if (grantedOn > today) break;
      if (e.leaveGrants.some((g) => ymd(g.grantedOn) === ymd(grantedOn))) continue;
      const expires = new Date(grantedOn.getTime()); const ex = new Date(expires.getTime() + 9 * 3600e3); ex.setUTCFullYear(ex.getUTCFullYear() + 2);
      await db.leaveGrant.create({ data: { employeeId: e.id, grantedOn, expiresOn: new Date(Date.UTC(ex.getUTCFullYear(), ex.getUTCMonth(), ex.getUTCDate()) - 9 * 3600e3), days: leaveDaysFor(months) } });
      count++;
    }
  }
  return count;
}

/** 残日数（古い付与から消化）と、直近の10日以上付与からの1年間の取得日数（年5日の義務） */
export function leaveStatus(grants: { grantedOn: Date; expiresOn: Date; days: number }[], taken: { date: string; days: number }[], today = new Date()) {
  const g = [...grants].sort((a, b) => +a.grantedOn - +b.grantedOn).map((x) => ({ ...x, left: x.days }));
  for (const t of [...taken].sort((a, b) => a.date.localeCompare(b.date))) {
    const d = new Date(t.date + "T12:00:00+09:00");
    let need = t.days;
    for (const x of g) {
      if (need <= 0) break;
      if (x.grantedOn <= d && d < x.expiresOn && x.left > 0) { const use = Math.min(x.left, need); x.left -= use; need -= use; }
    }
  }
  const remaining = g.filter((x) => x.expiresOn > today).reduce((a, x) => a + x.left, 0);
  const latest = [...g].reverse().find((x) => x.days >= 10 && x.grantedOn <= today);
  let duty: null | { from: Date; to: Date; taken: number; ok: boolean } = null;
  if (latest) {
    const to = addDays(latest.grantedOn, 365);
    const tk = taken.filter((t) => { const d = new Date(t.date + "T12:00:00+09:00"); return d >= latest.grantedOn && d < to; }).reduce((a, t) => a + t.days, 0);
    duty = { from: latest.grantedOn, to, taken: tk, ok: tk >= 5 };
  }
  return { remaining, duty, grants: g };
}

/* ───── 年末調整（令和8年分・簡易版） ───── */
export async function computeYearEnd(companyId: string, employeeId: string, year: number) {
  const e = await db.employee.findFirst({
    where: { id: employeeId, companyId },
    include: { payslips: { where: { run: { yearMonth: { startsWith: String(year) } } } }, bonusSlips: { where: { run: { paidOn: { gte: new Date(`${year}-01-01T00:00:00+09:00`), lt: new Date(`${year + 1}-01-01T00:00:00+09:00`) } } } }, yearEnd: { where: { year } } },
  });
  if (!e) throw new OpError("従業員が見つかりません");
  const y = e.yearEnd[0] ?? (await db.yearEndAdjustment.create({ data: { employeeId: e.id, year, dependents: e.dependents } }));
  const totalPay = e.payslips.reduce((a, p) => a + p.gross - Math.min(p.commute, 150000), 0) + e.bonusSlips.reduce((a, b) => a + b.amount, 0);
  const si = e.payslips.reduce((a, p) => a + p.healthIns + p.careIns + p.childSupport + p.pension + p.employmentIns, 0) + e.bonusSlips.reduce((a, b) => a + b.healthIns + b.careIns + b.childSupport + b.pension + b.employmentIns, 0) + y.otherSocialIns;
  const withheld = e.payslips.reduce((a, p) => a + p.incomeTax, 0) + e.bonusSlips.reduce((a, b) => a + b.incomeTax, 0);
  const income = employmentIncome(totalPay);
  const deductionsTotal = si + y.smallBizMutual + Math.min(y.lifeInsurance, 120000) + Math.min(y.earthquakeIns, 50000) + basicDeduction(income) + (y.hasSpouse && income <= 9000000 ? 380000 : 0) + 380000 * y.dependents;
  const taxable = Math.max(0, Math.floor((income - deductionsTotal) / 1000) * 1000);
  const tax = Math.max(0, annualTax(taxable) - Math.floor(y.housingLoanCredit * 1.021 / 100) * 100);
  return db.yearEndAdjustment.update({ where: { id: y.id }, data: { totalPay, employmentIncome: income, socialIns: si, deductionsTotal, taxable, annualTax: tax, withheld, difference: withheld - tax } });
}
