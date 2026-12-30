import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { COOKIE, signSession, verifySession, type Session } from "./session";
import { db } from "./db";
import { licenseGate } from "./license";

export async function getSession() {
  const c = await cookies();
  const s = await verifySession(c.get(COOKIE)?.value);
  if (!s) return null;
  // 停止したアカウント・権限を変えたアカウントは、ログイン中の画面でもすぐに反映する
  const u = await db.user.findUnique({ where: { id: s.uid }, select: { active: true, role: true, companyId: true } });
  if (!u?.active || u.companyId !== s.cid) return null;
  return { ...s, role: u.role };
}

export async function requireUser(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.mcp) redirect("/change-password");
  const ng = await licenseGate();
  if (ng) redirect(`${s.role === "ADMIN" ? "/license" : "/me"}?error=${encodeURIComponent(ng)}`);
  return s;
}

export async function requireAdmin(): Promise<Session> {
  const s = await requireUser();
  if (s.role !== "ADMIN") redirect("/me");
  return s;
}

export async function startSession(s: Session) {
  const c = await cookies();
  c.set(COOKIE, await signSession(s), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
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

export async function audit(s: Pick<Session, "cid" | "name">, action: string, target?: string) {
  await db.auditLog.create({ data: { companyId: s.cid, userName: s.name, action, target } });
}

/** レジは会社アカウントか、レジ利用を許可された従業員が使える */
export async function requirePos(): Promise<Session> {
  const s = await requireUser();
  if (s.role === "ADMIN") return s;
  const u = await db.user.findUnique({ where: { id: s.uid }, select: { canUsePos: true, active: true } });
  if (!u?.active || !u.canUsePos) redirect("/me");
  return s;
}
