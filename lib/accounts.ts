import type { AccountType } from "@prisma/client";
import type { Tx } from "./db";

export const DEFAULT_ACCOUNTS: { code: string; name: string; type: AccountType }[] = [
  { code: "111", name: "現金預金", type: "ASSET" },
  { code: "131", name: "売掛金", type: "ASSET" },
  { code: "135", name: "未収入金（オンライン決済）", type: "ASSET" },
  { code: "141", name: "商品", type: "ASSET" },
  { code: "151", name: "仮払消費税", type: "ASSET" },
  { code: "161", name: "有形固定資産", type: "ASSET" },
  { code: "171", name: "敷金・保証金", type: "ASSET" },
  { code: "211", name: "買掛金", type: "LIABILITY" },
  { code: "221", name: "未払金", type: "LIABILITY" },
  { code: "231", name: "預り金", type: "LIABILITY" },
  { code: "241", name: "仮受消費税", type: "LIABILITY" },
  { code: "251", name: "短期借入金", type: "LIABILITY" },
  { code: "261", name: "長期借入金", type: "LIABILITY" },
  { code: "311", name: "資本金", type: "EQUITY" },
  { code: "321", name: "繰越利益剰余金", type: "EQUITY" },
  { code: "411", name: "売上高", type: "REVENUE" },
  { code: "421", name: "雑収入", type: "REVENUE" },
  { code: "511", name: "売上原価", type: "EXPENSE" },
  { code: "515", name: "棚卸減耗損", type: "EXPENSE" },
  { code: "611", name: "給与手当", type: "EXPENSE" },
  { code: "612", name: "法定福利費", type: "EXPENSE" },
  { code: "613", name: "賞与", type: "EXPENSE" },
  { code: "621", name: "地代家賃", type: "EXPENSE" },
  { code: "631", name: "水道光熱費", type: "EXPENSE" },
  { code: "641", name: "通信費", type: "EXPENSE" },
  { code: "651", name: "消耗品費", type: "EXPENSE" },
  { code: "661", name: "支払手数料", type: "EXPENSE" },
  { code: "671", name: "旅費交通費", type: "EXPENSE" },
  { code: "681", name: "接待交際費", type: "EXPENSE" },
  { code: "682", name: "会議費", type: "EXPENSE" },
  { code: "691", name: "新聞図書費", type: "EXPENSE" },
  { code: "695", name: "減価償却費", type: "EXPENSE" },
  { code: "699", name: "雑費", type: "EXPENSE" },
  { code: "711", name: "支払利息", type: "EXPENSE" },
];

export const ACC = {
  cash: "111", ar: "131", gateway: "135", inventory: "141", taxPaid: "151", ap: "211", accrued: "221",
  withheld: "231", taxReceived: "241", capital: "311", sales: "411", cogs: "511", salary: "611",
  shrinkage: "515", otherIncome: "421", fee: "661",
} as const;

/** あとから増えた標準の勘定科目を、既存の会社にも追加する（同じコードがあれば何もしない） */
export async function ensureDefaultAccounts(tx: Tx, companyId: string) {
  await tx.account.createMany({ data: DEFAULT_ACCOUNTS.map((a) => ({ ...a, companyId })), skipDuplicates: true });
}

export type PostLine = { code: string; debit?: number; credit?: number; taxRate?: number | null };

export async function postJournal(
  tx: Tx,
  companyId: string,
  e: { date: Date; memo: string; source: string; sourceRef?: string; lines: PostLine[] },
) {
  const lines = e.lines.filter((l) => (l.debit ?? 0) > 0 || (l.credit ?? 0) > 0);
  const dr = lines.reduce((a, l) => a + (l.debit ?? 0), 0);
  const cr = lines.reduce((a, l) => a + (l.credit ?? 0), 0);
  if (dr !== cr) throw new Error(`仕訳の貸借が一致しません（借方${dr} / 貸方${cr}）`);
  if (dr === 0) return null;
  const accounts = await tx.account.findMany({ where: { companyId, code: { in: lines.map((l) => l.code) } } });
  const byCode = new Map(accounts.map((a) => [a.code, a.id]));
  return tx.journalEntry.create({
    data: {
      companyId, date: e.date, memo: e.memo, source: e.source, sourceRef: e.sourceRef,
      lines: {
        create: lines.map((l) => {
          const accountId = byCode.get(l.code);
          if (!accountId) throw new Error(`勘定科目 ${l.code} がありません`);
          return { accountId, debit: l.debit ?? 0, credit: l.credit ?? 0, taxRate: l.taxRate ?? null };
        }),
      },
    },
  });
}
