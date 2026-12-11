"use server";
import { audit, requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { ACC, postJournal } from "@/lib/accounts";
import { EXPENSE_ACCOUNTS } from "@/lib/ai-data";
import { attempt, int, str } from "@/lib/action";
import { OpError } from "@/lib/errors";
import { parseYmd } from "@/lib/format";

/** 読み取った請求書を経費（または仕入）として仕訳に登録する */
export async function registerReadInvoice(f: FormData) {
  const s = await requireAdmin();
  const vendor = str(f, "vendor"), date = str(f, "date"), code = str(f, "account"), paid = str(f, "paid") === "yes";
  const subtotal = int(f, "subtotal"), tax = int(f, "tax"), total = int(f, "total");
  const memoExtra = str(f, "number");
  await attempt("/ai/read", `${vendor} の請求書を会計に登録しました`, async () => {
    if (!vendor) throw new OpError("発行元を入力してください");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new OpError("日付を YYYY-MM-DD で入力してください");
    if (!EXPENSE_ACCOUNTS.some((a) => a.code === code)) throw new OpError("勘定科目を選んでください");
    if (![subtotal, tax, total].every((n) => Number.isInteger(n) && n >= 0)) throw new OpError("金額を正しく入力してください");
    if (subtotal + tax !== total) throw new OpError(`税抜 ${subtotal.toLocaleString()}円 ＋ 消費税 ${tax.toLocaleString()}円 が合計 ${total.toLocaleString()}円 と合いません`);
    if (total === 0) throw new OpError("金額が0円です");
    const credit = paid ? ACC.cash : code === ACC.inventory ? ACC.ap : ACC.accrued;
    await db.$transaction((tx) =>
      postJournal(tx, s.cid, {
        date: parseYmd(date),
        memo: `${vendor}${memoExtra ? ` 請求書 ${memoExtra}` : ""}${paid ? "（支払済み）" : ""}`,
        source: "AI読み取り",
        lines: [{ code, debit: subtotal }, { code: ACC.taxPaid, debit: tax }, { code: credit, credit: total }],
      }),
    );
    await audit(s, "AI読み取りの請求書を会計に登録", vendor);
  });
}
