import { db } from "./db";
import { DEFAULT_ACCOUNTS } from "./accounts";
import bcrypt from "bcryptjs";

export async function createCompany(input: { company: string; adminName: string; email: string; password: string }) {
  const passwordHash = await bcrypt.hash(input.password, 10);
  return db.$transaction(async (tx) => {
    const c = await tx.company.create({ data: { name: input.company } });
    await tx.warehouse.create({ data: { companyId: c.id, name: "本社倉庫", isDefault: true } });
    await tx.account.createMany({ data: DEFAULT_ACCOUNTS.map((a) => ({ ...a, companyId: c.id })) });
    const u = await tx.user.create({ data: { companyId: c.id, email: input.email.toLowerCase(), name: input.adminName, passwordHash, role: "ADMIN" } });
    await tx.auditLog.create({ data: { companyId: c.id, userName: u.name, action: "会社アカウントを作成" } });
    return { company: c, user: u };
  });
}
