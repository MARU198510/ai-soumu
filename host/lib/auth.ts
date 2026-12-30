import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { COOKIE, signSession, verifySession, type Session } from "./session";
import { db } from "./db";

export async function getSession(): Promise<Session | null> {
  const s = await verifySession((await cookies()).get(COOKIE)?.value);
  if (!s) return null;
  // 停止・権限変更は、ログイン中の画面にもすぐに反映する
  const u = await db.operator.findUnique({ where: { id: s.uid }, select: { active: true, role: true, name: true, mustChangePassword: true } });
  return u?.active ? { uid: s.uid, name: u.name, role: u.role, mcp: u.mustChangePassword } : null;
}

/** 担当者（全員） */
export async function requireOp(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.mcp) redirect("/change-password");
  return s;
}

/** 管理者だけ（プラン・料金・請求・版の配布・担当者・設定） */
export async function requireAdmin(): Promise<Session> {
  const s = await requireOp();
  if (s.role !== "ADMIN") redirect("/?error=" + encodeURIComponent("この画面は管理者だけが使えます"));
  return s;
}

export async function startSession(s: Session) {
  (await cookies()).set(COOKIE, await signSession(s), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 12 });
}
export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export const hashPassword = (p: string) => bcrypt.hash(p, 10);
export const checkPassword = (p: string, h: string) => bcrypt.compare(p, h);
export function passwordProblem(p: string): string | null {
  if (p.length < 10) return "パスワードは10文字以上にしてください";
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return "英字と数字を両方含めてください";
  return null;
}

export async function audit(s: Pick<Session, "name">, action: string, target?: string) {
  await db.auditLog.create({ data: { userName: s.name, action, target } });
}
