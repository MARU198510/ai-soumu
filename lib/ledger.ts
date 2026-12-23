import type { AccountType } from "@prisma/client";
import { db } from "./db";
import { carries, counterpart, debitNormal, runningBalance } from "./statements";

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
    return { id: a.id, code: a.code, name: a.name, type: a.type, debit: d, credit: c, balance: debitNormal(a.type) ? d - c : c - d };
  });
}

/** 総勘定元帳・出納帳：科目ごとに、繰越残高と期間内の明細（相手科目つき） */
export async function ledger(companyId: string, from: Date, to: Date, code?: string) {
  const [before, lines] = await Promise.all([
    balances(companyId, from),
    db.journalLine.findMany({
      where: { entry: { companyId, date: { gte: from, lt: to } }, ...(code ? { account: { code } } : {}) },
      include: { entry: { select: { date: true, memo: true, lines: { select: { debit: true, account: { select: { code: true, name: true } } } } } } },
      orderBy: [{ entry: { date: "asc" } }, { entry: { createdAt: "asc" } }, { id: "asc" }],
    }),
  ]);
  const byAcc = new Map<string, typeof lines>();
  for (const l of lines) { const a = byAcc.get(l.accountId); if (a) a.push(l); else byAcc.set(l.accountId, [l]); }
  return before
    .filter((a) => !code || a.code === code)
    .map((a) => {
      const rows = (byAcc.get(a.id) ?? []).map((l) => ({ id: l.id, date: l.entry.date, memo: l.entry.memo, other: counterpart(l, l.entry.lines), taxRate: l.taxRate, debit: l.debit, credit: l.credit }));
      // 収益・費用は期間の最初を0として累計する
      return { code: a.code, name: a.name, type: a.type, carries: carries(a.type), ...runningBalance(carries(a.type) ? a.balance : 0, rows, debitNormal(a.type)) };
    })
    .filter((a) => code || a.rows.length || a.opening);
}
