/** 帳簿・決算書の計算（DBに触らない純粋な関数。テストあり） */
import type { AccountType } from "@prisma/client";

const CASH = "111";
const TAX_CODES = ["151", "241"]; // 仮払消費税・仮受消費税
const DEPRECIATION = "695";
export const debitNormal = (t: AccountType) => t === "ASSET" || t === "EXPENSE";
/** 貸借対照表の科目（前の期間の残高を繰り越す） */
export const carries = (t: AccountType) => t === "ASSET" || t === "LIABILITY" || t === "EQUITY";

/** 相手科目。消費税の行は除いて数え、2つ以上なら「諸口」 */
export function counterpart(line: { debit: number }, entryLines: { debit: number; account: { code: string; name: string } }[]) {
  const other = entryLines.filter((l) => l.debit > 0 !== line.debit > 0);
  const main = other.filter((l) => !TAX_CODES.includes(l.account.code));
  const names = [...new Set((main.length ? main : other).map((l) => l.account.name))];
  return names.length > 1 ? "諸口" : names[0] ?? "";
}

/** 繰越残高から順に残高を計算する */
export function runningBalance<T extends { debit: number; credit: number }>(opening: number, lines: T[], debitSide: boolean) {
  let bal = opening, debit = 0, credit = 0;
  const rows = lines.map((l) => {
    debit += l.debit; credit += l.credit;
    bal += debitSide ? l.debit - l.credit : l.credit - l.debit;
    return { ...l, balance: bal };
  });
  return { opening, rows, debit, credit, closing: bal };
}

type B = { code: string; name: string; type: AccountType; debit: number; credit: number };
export type Row = [label: string, amount: number];

/** 損益計算書 */
export function profitAndLoss(b: B[]) {
  const amt = (x: B) => (debitNormal(x.type) ? x.debit - x.credit : x.credit - x.debit);
  const pick = (f: (x: B) => boolean): Row[] => b.filter((x) => f(x) && amt(x) !== 0).map((x) => [x.name, amt(x)]);
  const sum = (r: Row[]) => r.reduce((a, x) => a + x[1], 0);
  const sales = pick((x) => x.type === "REVENUE" && x.code === "411");
  const otherIncome = pick((x) => x.type === "REVENUE" && x.code !== "411");
  const cogs = sum(pick((x) => x.type === "EXPENSE" && x.code === "511"));
  const sga = pick((x) => x.type === "EXPENSE" && x.code !== "511" && x.code < "700");
  const otherExpense = pick((x) => x.type === "EXPENSE" && x.code >= "700");
  const gross = sum(sales) - cogs, operating = gross - sum(sga);
  return { sales: sum(sales), cogs, gross, sga, sgaTotal: sum(sga), operating, otherIncome, otherExpense, net: operating + sum(otherIncome) - sum(otherExpense) };
}

/** キャッシュフロー計算書（間接法）。b は期間内の増減 */
export function cashFlow(b: B[], openingCash: number) {
  const inc = (x: B) => x.credit - x.debit; // 現金が増える向きをプラスにした増減
  const net = b.filter((x) => x.type === "REVENUE" || x.type === "EXPENSE").reduce((a, x) => a + inc(x), 0);
  const dep = b.filter((x) => x.code === DEPRECIATION).reduce((a, x) => a - inc(x), 0);
  const fixed = (x: B) => x.type === "ASSET" && (x.code.startsWith("16") || x.code.startsWith("17"));
  const loan = (x: B) => x.type === "LIABILITY" && (x.code.startsWith("25") || x.code.startsWith("26"));
  const rows = (f: (x: B) => boolean): Row[] => b.filter((x) => f(x) && inc(x) !== 0).map((x) => [`${x.name}の増減`, inc(x)]);
  const nz = (r: Row[]) => r.filter((x) => x[1] !== 0);

  const operating: Row[] = [["当期純利益", net], ...nz([["減価償却費", dep]]), ...rows((x) => x.type === "ASSET" && x.code !== CASH && !fixed(x)), ...rows((x) => x.type === "LIABILITY" && !loan(x))];
  // 減価償却は固定資産を直接減らす仕訳なので、お金の動きだけになるよう足し戻す
  const investing: Row[] = nz([
    ["固定資産の取得・売却", b.filter((x) => fixed(x) && x.code.startsWith("16")).reduce((a, x) => a + inc(x), 0) - dep],
    ["敷金・保証金の増減", b.filter((x) => fixed(x) && x.code.startsWith("17")).reduce((a, x) => a + inc(x), 0)],
  ]);
  const financing: Row[] = [...rows(loan), ...rows((x) => x.type === "EQUITY")];
  const sum = (r: Row[]) => r.reduce((a, x) => a + x[1], 0);
  const change = sum(operating) + sum(investing) + sum(financing);
  const booked = b.filter((x) => x.code === CASH).reduce((a, x) => a - inc(x), 0);
  return { operating, investing, financing, op: sum(operating), inv: sum(investing), fin: sum(financing), change, opening: openingCash, closing: openingCash + change, ok: change === booked };
}
