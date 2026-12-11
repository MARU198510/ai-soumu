import type { AccountType } from "@prisma/client";
import { db } from "./db";

export type Bal = { id: string; code: string; name: string; type: AccountType; debit: number; credit: number; balance: number };

/** 期間内の勘定科目別の借方・貸方合計と残高（資産・費用は借方残、その他は貸方残を正） */
export async function balances(companyId: string, to?: Date, from?: Date): Promise<Bal[]> {
  const accounts = await db.account.findMany({ where: { companyId }, orderBy: { code: "asc" } });
  const sums = await db.journalLine.groupBy({
    by: ["accountId"],
    _sum: { debit: true, credit: true },
    where: { entry: { companyId, date: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } },
  });
  const m = new Map(sums.map((s) => [s.accountId, s._sum]));
  return accounts.map((a) => {
    const d = m.get(a.id)?.debit ?? 0, c = m.get(a.id)?.credit ?? 0;
    const debitNormal = a.type === "ASSET" || a.type === "EXPENSE";
    return { id: a.id, code: a.code, name: a.name, type: a.type, debit: d, credit: c, balance: debitNormal ? d - c : c - d };
  });
}
