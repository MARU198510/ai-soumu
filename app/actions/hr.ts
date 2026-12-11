"use server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { audit, hashPassword, requireAdmin, requireUser } from "@/lib/auth";
import { attempt, back, int, str } from "@/lib/action";
import { confirmPayroll } from "@/lib/ops";
import { parseYmd, todayStr } from "@/lib/format";

export async function addEmployee(f: FormData) {
  const s = await requireAdmin();
  const code = str(f, "code"), name = str(f, "name"), baseSalary = int(f, "baseSalary"), commute = int(f, "commute");
  if (!code || !name || !(baseSalary > 0)) back("/hr", { error: "社員番号・氏名・基本給を入力してください" });
  if (await db.employee.findUnique({ where: { companyId_code: { companyId: s.cid, code } } })) back("/hr", { error: `社員番号 ${code} はすでに使われています` });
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
  const workDate = todayStr();
  const ex = await db.attendance.findUnique({ where: { employeeId_workDate: { employeeId: eid, workDate } } });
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

export async function toggleUser(id: string) {
  const s = await requireAdmin();
  if (id === s.uid) back("/admin/users", { error: "自分のアカウントは停止できません" });
  const u = await db.user.findFirst({ where: { id, companyId: s.cid } });
  if (!u) back("/admin/users", { error: "アカウントが見つかりません" });
  await db.user.update({ where: { id }, data: { active: !u.active } });
  await audit(s, u.active ? "アカウントを停止" : "アカウントを再開", u.name);
  back("/admin/users", { ok: `${u.name}さんのアカウントを${u.active ? "停止" : "再開"}しました` });
}
