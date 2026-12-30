"use server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { limitProblem } from "@/lib/license";
import { audit, hashPassword, requireAdmin, requireUser } from "@/lib/auth";
import { attempt, back, int, str } from "@/lib/action";
import { confirmPayroll } from "@/lib/ops";
import { openNightShift } from "@/lib/hr-data";
import { confirmBonus, computeYearEnd, grantDueLeave } from "@/lib/hr-ops";
import { KENPO_RATES_2026 } from "@/lib/rates";

import { parseYmd, todayStr } from "@/lib/format";

export async function addEmployee(f: FormData) {
  const s = await requireAdmin();
  const code = str(f, "code"), name = str(f, "name"), baseSalary = int(f, "baseSalary"), commute = int(f, "commute");
  if (!code || !name || !(baseSalary > 0)) back("/hr", { error: "社員番号・氏名・基本給を入力してください" });
  if (await db.employee.findUnique({ where: { companyId_code: { companyId: s.cid, code } } })) back("/hr", { error: `社員番号 ${code} はすでに使われています` });
  const over = await limitProblem("employees");
  if (over) back("/hr", { error: over });
  await db.employee.create({ data: { companyId: s.cid, code, name, department: str(f, "department") || null, baseSalary, commute: commute >= 0 ? commute : 0, hiredOn: str(f, "hiredOn") ? parseYmd(str(f, "hiredOn")) : null } });
  await audit(s, "従業員を追加", name);
  back("/hr", { ok: `${name}さんを追加しました。ログイン用のアカウントは「アカウント」画面で発行できます。` });
}

export async function runPayroll(f: FormData) {
  const s = await requireAdmin();
  const ym = str(f, "ym");
  return attempt("/hr", `${ym} の給与を確定しました。明細と仕訳を作りました。`, async () => {
    await confirmPayroll(s.cid, ym, parseYmd(str(f, "payDate") || todayStr()));
    await audit(s, "給与を確定（明細・仕訳を自動作成）", ym);
  });
}

async function myEmployee() {
  const s = await requireUser();
  const u = await db.user.findUnique({ where: { id: s.uid } });
  if (!u?.employeeId) back("/me", { error: "このアカウントは従業員情報とつながっていません" });
  return { s, eid: u.employeeId };
}

export async function clockIn() {
  const { s, eid } = await myEmployee();
  const workDate = todayStr();
  const ex = await db.attendance.findUnique({ where: { employeeId_workDate: { employeeId: eid, workDate } } });
  if (ex?.clockIn) back("/me", { error: "今日はもう出勤しています" });
  await db.attendance.upsert({ where: { employeeId_workDate: { employeeId: eid, workDate } }, create: { employeeId: eid, workDate, clockIn: new Date() }, update: { clockIn: new Date() } });
  await audit(s, "出勤");
  back("/me", { ok: "出勤を記録しました。今日もよろしくお願いします。" });
}

export async function clockOut() {
  const { s, eid } = await myEmployee();
  const ex = (await openNightShift(eid)) ?? (await db.attendance.findUnique({ where: { employeeId_workDate: { employeeId: eid, workDate: todayStr() } } }));
  if (!ex?.clockIn) back("/me", { error: "先に出勤を記録してください" });
  if (ex.clockOut) back("/me", { error: "今日はもう退勤しています" });
  await db.attendance.update({ where: { id: ex.id }, data: { clockOut: new Date() } });
  await audit(s, "退勤");
  back("/me", { ok: "退勤を記録しました。おつかれさまでした。" });
}

export async function issueAccount(f: FormData) {
  const s = await requireAdmin();
  const employeeId = str(f, "employeeId"), email = str(f, "email").toLowerCase();
  const e = await db.employee.findFirst({ where: { id: employeeId, companyId: s.cid }, include: { user: true } });
  if (!e || !email) back("/admin/users", { error: "従業員とメールアドレスを入力してください" });
  if (e.user) back("/admin/users", { error: `${e.name}さんのアカウントはすでにあります` });
  if (await db.user.findUnique({ where: { email } })) back("/admin/users", { error: "このメールアドレスはすでに使われています" });
  const temp = "Tmp" + crypto.randomBytes(5).toString("hex") + "7";
  await db.user.create({ data: { companyId: s.cid, email, name: e.name, role: "EMPLOYEE", employeeId: e.id, mustChangePassword: true, passwordHash: await hashPassword(temp) } });
  await audit(s, "従業員アカウントを発行", e.name);
  back("/admin/users", { ok: `${e.name}さんのアカウントを発行しました。仮パスワード：${temp}（はじめてのログインで変更が求められます。この表示は一度だけです）` });
}

export async function setUserActive(id: string, active: boolean) {
  const s = await requireAdmin();
  if (id === s.uid) back("/admin/users", { error: "自分のアカウントは停止できません" });
  const u = await db.user.findFirst({ where: { id, companyId: s.cid } });
  if (!u) back("/admin/users", { error: "アカウントが見つかりません" });
  await db.user.update({ where: { id }, data: { active } });
  if (u.active !== active) await audit(s, active ? "アカウントを再開" : "アカウントを停止", u.name);
  back("/admin/users", { ok: `${u.name}さんのアカウントを${active ? "再開" : "停止"}しました` });
}

/* ───── フェーズ3 ───── */

const isYmd = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseYmd(s).getTime());
const optDate = (f: FormData, k: string) => (str(f, k) ? parseYmd(str(f, k)) : null);
/** 同じ日の申請・承認済みと合わせて1日を超えるか */
async function leaveTaken(employeeId: string, date: string, days: number) {
  const r = await db.leaveRequest.aggregate({ _sum: { days: true }, where: { employeeId, date, status: { not: "却下" } } });
  return (r._sum.days ?? 0) + days > 1;
}
const nz = (n: number) => (Number.isFinite(n) && n >= 0 ? n : 0);

export async function updateEmployee(id: string, f: FormData) {
  const s = await requireAdmin();
  const e = await db.employee.findFirst({ where: { id, companyId: s.cid } });
  if (!e) back("/hr", { error: "従業員が見つかりません" });
  const name = str(f, "name"), baseSalary = int(f, "baseSalary");
  const path = `/hr/employees/${id}`;
  if (!name || !(baseSalary > 0)) back(path, { error: "氏名と基本給を入力してください" });
  const std = int(f, "stdMonthly");
  await db.employee.update({
    where: { id },
    data: {
      name, department: str(f, "department") || null, jobTitle: str(f, "jobTitle") || null, gender: str(f, "gender") || null, address: str(f, "address") || null,
      emergencyContact: str(f, "emergencyContact") || null, bankAccount: str(f, "bankAccount") || null,
      hiredOn: optDate(f, "hiredOn"), leftOn: optDate(f, "leftOn"), birthDate: optDate(f, "birthDate"),
      baseSalary, commute: nz(int(f, "commute")), positionAllowance: nz(int(f, "positionAllowance")), housingAllowance: nz(int(f, "housingAllowance")),
      familyAllowance: nz(int(f, "familyAllowance")), fixedOvertimePay: nz(int(f, "fixedOvertimePay")), dependents: nz(int(f, "dependents")),
      residentTaxMonthly: nz(int(f, "residentTaxMonthly")), stdMonthly: std > 0 ? std : null,
      socialIns: f.get("socialIns") === "on", employmentInsured: f.get("employmentInsured") === "on", active: !str(f, "leftOn") || parseYmd(str(f, "leftOn")) > new Date(),
    },
  });
  await audit(s, "従業員情報を更新", name);
  back(path, { ok: "保存しました" });
}

export async function saveBonus(f: FormData) {
  const s = await requireAdmin();
  const amounts: Record<string, number> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("a_") && Number(v) > 0) amounts[k.slice(2)] = Math.round(Number(v));
  const name = str(f, "name") || "賞与", paidOn = str(f, "paidOn");
  return attempt("/hr/bonus", `「${name}」を確定しました。明細と仕訳を作りました。`, async () => {
    await confirmBonus(s.cid, name, paidOn ? parseYmd(paidOn) : new Date(), amounts);
    await audit(s, "賞与を確定（明細・仕訳を自動作成）", name);
  });
}

export async function grantLeave() {
  const s = await requireAdmin();
  return attempt("/hr/leave", "", async () => {
    const n = await grantDueLeave(s.cid);
    await audit(s, `有給休暇を付与（${n}件）`);
    back("/hr/leave", { ok: n ? `${n}件の有給休暇を付与しました。` : "新しく付与する有給休暇はありませんでした。" });
  });
}

export async function requestLeave(f: FormData) {
  const { s, eid } = await myEmployee();
  const date = str(f, "date"), days = Number(str(f, "days") || 1);
  if (!isYmd(date) || ![0.5, 1].includes(days)) back("/me", { error: "日付と日数を選んでください" });
  if (await leaveTaken(eid, date, days)) back("/me", { error: `${date} はすでに申請しています` });
  await db.leaveRequest.create({ data: { employeeId: eid, date, days, reason: str(f, "reason") || null } });
  await audit(s, `有給休暇を申請（${date}・${days}日）`);
  back("/me", { ok: "有給休暇を申請しました。承認されると残日数に反映されます。" });
}

export async function decideLeave(id: string, approve: boolean) {
  const s = await requireAdmin();
  const r = await db.leaveRequest.findFirst({ where: { id, employee: { companyId: s.cid } }, include: { employee: true } });
  if (!r) back("/hr/leave", { error: "申請が見つかりません" });
  await db.leaveRequest.update({ where: { id }, data: { status: approve ? "承認" : "却下" } });
  await audit(s, `有給休暇の申請を${approve ? "承認" : "却下"}（${r.date}）`, r.employee.name);
  back("/hr/leave", { ok: `${r.employee.name}さんの申請を${approve ? "承認" : "却下"}しました` });
}

export async function addLeaveForEmployee(f: FormData) {
  const s = await requireAdmin();
  const employeeId = str(f, "employeeId"), date = str(f, "date"), days = Number(str(f, "days") || 1);
  const e = await db.employee.findFirst({ where: { id: employeeId, companyId: s.cid } });
  if (!e || !isYmd(date)) back("/hr/leave", { error: "従業員と日付を選んでください" });
  if (![0.5, 1].includes(days)) back("/hr/leave", { error: "日数は 1日 か 半日 を選んでください" });
  if (await leaveTaken(employeeId, date, days)) back("/hr/leave", { error: `${e.name}さんの ${date} の有給休暇はすでに登録・申請されています` });
  await db.leaveRequest.create({ data: { employeeId, date, days, status: "承認", reason: str(f, "reason") || "会社が時季指定" } });
  await audit(s, `有給休暇を登録（${date}）`, e.name);
  back("/hr/leave", { ok: `${e.name}さんの有給休暇を登録しました` });
}

export async function saveYearEnd(employeeId: string, year: number, f: FormData) {
  const s = await requireAdmin();
  const e = await db.employee.findFirst({ where: { id: employeeId, companyId: s.cid } });
  if (!e) back("/hr/year-end", { error: "従業員が見つかりません" });
  await db.yearEndAdjustment.upsert({
    where: { employeeId_year: { employeeId, year } },
    create: { employeeId, year },
    update: {},
  });
  await db.yearEndAdjustment.update({
    where: { employeeId_year: { employeeId, year } },
    data: {
      lifeInsurance: nz(int(f, "lifeInsurance")), earthquakeIns: nz(int(f, "earthquakeIns")), smallBizMutual: nz(int(f, "smallBizMutual")),
      otherSocialIns: nz(int(f, "otherSocialIns")), housingLoanCredit: nz(int(f, "housingLoanCredit")), hasSpouse: f.get("hasSpouse") === "on", dependents: nz(int(f, "dependents")),
    },
  });
  return attempt(`/hr/year-end?y=${year}`, `${e.name}さんの年末調整を計算しました`, async () => {
    await computeYearEnd(s.cid, employeeId, year);
    await audit(s, `年末調整を計算（${year}年分）`, e.name);
  });
}

export async function finalizeYearEnd(year: number) {
  const s = await requireAdmin();
  const emps = await db.employee.findMany({ where: { companyId: s.cid, active: true } });
  return attempt(`/hr/year-end?y=${year}`, `${year}年分の年末調整を確定しました。源泉徴収票を発行できます。`, async () => {
    for (const e of emps) {
      const y = await computeYearEnd(s.cid, e.id, year);
      await db.yearEndAdjustment.update({ where: { id: y.id }, data: { finalizedAt: new Date() } });
    }
    await audit(s, `${year}年分の年末調整を確定`);
  });
}

export async function updateCompany(f: FormData) {
  const s = await requireAdmin();
  const name = str(f, "name");
  if (!name) back("/settings", { error: "会社名を入力してください" });
  const pref = str(f, "kenpoPref");
  const prev = await db.company.findUniqueOrThrow({ where: { id: s.cid } });
  // 都道府県を変えたときはその料率、そうでなければ入力された料率
  const rate = pref !== prev.kenpoPref && KENPO_RATES_2026[pref] ? KENPO_RATES_2026[pref] : Number(str(f, "healthRate")) || 9.85;
  await db.company.update({
    where: { id: s.cid },
    data: {
      name, address: str(f, "address") || null, phone: str(f, "phone") || null, invoiceRegNo: str(f, "invoiceRegNo") || null, bankInfo: str(f, "bankInfo") || null,
      kenpoPref: pref || "東京都", healthRate: rate, empInsKind: str(f, "empInsKind") || "一般", scheduledHours: int(f, "scheduledHours") > 0 ? int(f, "scheduledHours") : 160, payDay: Math.min(31, Math.max(1, int(f, "payDay") || 25)),
    },
  });
  await audit(s, "会社の設定を変更");
  back("/settings", { ok: "保存しました" });
}
