"use server";
import { registrationOpen } from "@/lib/signup";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit, checkPassword, endSession, getSession, hashPassword, passwordProblem, startSession } from "@/lib/auth";
import { createCompany } from "@/lib/company";
import { back, str } from "@/lib/action";

export async function login(f: FormData) {
  const email = str(f, "email").toLowerCase(), password = str(f, "password");
  const u = await db.user.findUnique({ where: { email } });
  if (!u || !u.active || !(await checkPassword(password, u.passwordHash))) back("/login", { error: "メールアドレスかパスワードが違います" });
  await db.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
  await startSession({ uid: u.id, cid: u.companyId, role: u.role, name: u.name, mcp: u.mustChangePassword });
  await audit({ cid: u.companyId, name: u.name }, "ログイン");
  redirect(u.mustChangePassword ? "/change-password" : "/");
}

export async function register(f: FormData) {
  if (!(await registrationOpen())) back("/register", { error: "新しい会社の登録は受け付けていません" });
  const company = str(f, "company"), adminName = str(f, "name"), email = str(f, "email").toLowerCase(), password = str(f, "password");
  if (!company || !adminName || !email) back("/register", { error: "すべての項目を入力してください" });
  const p = passwordProblem(password);
  if (p) back("/register", { error: p });
  if (await db.user.findUnique({ where: { email } })) back("/register", { error: "このメールアドレスはすでに登録されています" });
  const { user } = await createCompany({ company, adminName, email, password });
  await startSession({ uid: user.id, cid: user.companyId, role: "ADMIN", name: user.name, mcp: false });
  redirect("/dashboard");
}

export async function changePassword(f: FormData) {
  const s = await getSession();
  if (!s) redirect("/login");
  const cur = str(f, "current"), next = str(f, "next"), again = str(f, "again");
  const u = await db.user.findUniqueOrThrow({ where: { id: s.uid } });
  if (!(await checkPassword(cur, u.passwordHash))) back("/change-password", { error: "今のパスワードが違います" });
  if (next !== again) back("/change-password", { error: "新しいパスワードが一致しません" });
  const p = passwordProblem(next);
  if (p) back("/change-password", { error: p });
  if (next === cur) back("/change-password", { error: "今と違うパスワードにしてください" });
  await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false } });
  await startSession({ ...s, mcp: false });
  await audit(s, "パスワードを変更");
  redirect("/");
}

export async function logout() {
  const s = await getSession();
  if (s) await audit(s, "ログアウト");
  await endSession();
  redirect("/login");
}
