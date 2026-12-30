"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit, checkPassword, endSession, getSession, hashPassword, passwordProblem, startSession } from "@/lib/auth";
import { back, str } from "@/lib/action";
import { initMaster } from "@/lib/setting";

const MAX_FAIL = 5, LOCK_MIN = 15;

export async function login(f: FormData) {
  const email = str(f, "email").toLowerCase(), password = str(f, "password");
  const u = await db.operator.findUnique({ where: { email } });
  const bad = "メールアドレスかパスワードが違います";
  if (!u || !u.active) back("/login", { error: bad });
  if (u.lockedUntil && u.lockedUntil > new Date()) back("/login", { error: `続けて間違えたため、ログインを${LOCK_MIN}分間止めています` });
  if (!(await checkPassword(password, u.passwordHash))) {
    const { failedCount } = await db.operator.update({ where: { id: u.id }, data: { failedCount: { increment: 1 } } });
    if (failedCount >= MAX_FAIL) {
      await db.operator.update({ where: { id: u.id }, data: { failedCount: 0, lockedUntil: new Date(Date.now() + LOCK_MIN * 60_000) } });
      await audit(u, `ログインに${MAX_FAIL}回失敗したため一時停止`);
    }
    back("/login", { error: bad });
  }
  await db.operator.update({ where: { id: u.id }, data: { lastLoginAt: new Date(), failedCount: 0, lockedUntil: null } });
  await startSession({ uid: u.id, role: u.role, name: u.name, mcp: u.mustChangePassword });
  await audit(u, "ログイン");
  redirect(u.mustChangePassword ? "/change-password" : "/");
}

/** 最初の管理者を作る。1人でもいれば使えない */
export async function setup(f: FormData) {
  const companyName = str(f, "company"), name = str(f, "name"), email = str(f, "email").toLowerCase(), password = str(f, "password");
  if (await db.operator.count()) back("/login", { error: "初期設定は済んでいます" });
  if (!companyName || !name || !email) back("/setup", { error: "すべての項目を入力してください" });
  const p = passwordProblem(password);
  if (p) back("/setup", { error: p });
  const passwordHash = await hashPassword(password);
  const u = await db.$transaction(async (tx) => {
    await tx.$executeRaw`LOCK TABLE "Operator" IN EXCLUSIVE MODE`;
    if (await tx.operator.count()) return null;
    await initMaster(tx);
    await tx.setting.update({ where: { id: "main" }, data: { companyName } });
    return tx.operator.create({ data: { name, email, passwordHash, role: "ADMIN" } });
  });
  if (!u) back("/login", { error: "初期設定は済んでいます" });
  await startSession({ uid: u.id, role: u.role, name: u.name, mcp: false });
  await audit(u, "運営管理システムの初期設定");
  redirect("/");
}

export async function changePassword(f: FormData) {
  const s = await getSession();
  if (!s) redirect("/login");
  const next = str(f, "next");
  const u = await db.operator.findUniqueOrThrow({ where: { id: s.uid } });
  if (!(await checkPassword(str(f, "current"), u.passwordHash))) back("/change-password", { error: "今のパスワードが違います" });
  if (next !== str(f, "again")) back("/change-password", { error: "新しいパスワードが一致しません" });
  const p = passwordProblem(next);
  if (p) back("/change-password", { error: p });
  if (next === str(f, "current")) back("/change-password", { error: "今と違うパスワードにしてください" });
  await db.operator.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false } });
  await audit(s, "パスワードを変更");
  redirect("/?ok=" + encodeURIComponent("パスワードを変更しました"));
}

export async function logout() {
  await endSession();
  redirect("/login");
}
