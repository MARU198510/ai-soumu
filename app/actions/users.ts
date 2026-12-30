"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db, lockRow } from "@/lib/db";
import { audit, hashPassword, requireAdmin } from "@/lib/auth";
import { attempt, str } from "@/lib/action";
import { OpError } from "@/lib/errors";
import { limitProblem } from "@/lib/license";

export type AddAdminResult = { ok: true; name: string; email: string; password: string } | { ok: false; error: string; name: string; email: string };

/** 会社アカウント（管理者）を追加する */
export async function addAdmin(f: FormData): Promise<AddAdminResult> {
  const s = await requireAdmin();
  const name = str(f, "name"), email = str(f, "email").toLowerCase();
  if (!name || !/^[^\s@]+@[^\s@]+$/.test(email)) return { ok: false, error: "名前とメールアドレスを入力してください", name, email };
  const password = `a1${randomBytes(9).toString("base64url")}`, passwordHash = await hashPassword(password);
  try {
    await db.$transaction(async (tx) => {
      await lockRow(tx, "Company", s.cid); // 同時に追加して上限を超えないようにする
      const over = await limitProblem("admins", tx);
      if (over) throw new OpError(`${over}。使っていない会社アカウントを停止すると追加できます`);
      if (await tx.user.findUnique({ where: { email } })) throw new OpError("このメールアドレスはすでに使われています");
      await tx.user.create({ data: { companyId: s.cid, email, name, role: "ADMIN", mustChangePassword: true, passwordHash } });
    });
  } catch (e) {
    if (e instanceof OpError) return { ok: false, error: e.message, name, email };
    throw e;
  }
  await audit(s, "会社アカウント（管理者）を追加", name);
  revalidatePath("/admin/users");
  return { ok: true, name, email, password };
}

export async function setUserActive(id: string, active: boolean) {
  const s = await requireAdmin();
  return attempt("/admin/users", `アカウントを${active ? "再開" : "停止"}しました`, async () => {
    if (id === s.uid) throw new OpError("自分のアカウントは停止できません");
    const u = await db.$transaction(async (tx) => {
      await lockRow(tx, "Company", s.cid);
      const u = await tx.user.findFirst({ where: { id, companyId: s.cid } });
      if (!u) throw new OpError("アカウントが見つかりません");
      if (u.active === active) return null; // 2度押し・別の画面で済んでいる
      if (u.role === "ADMIN") {
        const over = active ? await limitProblem("admins", tx) : null;
        if (over) throw new OpError(over);
        // 管理者どうしが同時に停止し合って、だれも入れなくなるのを防ぐ
        if (!active && !(await tx.user.count({ where: { companyId: s.cid, role: "ADMIN", active: true, id: { not: id } } }))) throw new OpError("最後の管理者は停止できません");
      }
      return tx.user.update({ where: { id }, data: { active } });
    });
    if (u) await audit(s, active ? "アカウントを再開" : "アカウントを停止", u.name);
  });
}
