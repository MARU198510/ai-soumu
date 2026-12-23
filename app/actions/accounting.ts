"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { back, int, str, taxChoice } from "@/lib/action";
import { ACC, postJournal, type PostLine } from "@/lib/accounts";
import { parseYmd } from "@/lib/format";
import { splitTax } from "@/lib/bank/match";

export async function manualJournal(f: FormData) {
  const s = await requireAdmin();
  const date = str(f, "date"), memo = str(f, "memo"), dr = str(f, "dr"), cr = str(f, "cr"), amount = int(f, "amount");
  const path = "/accounting?tab=journal";
  if (!date || !memo) back(path, { error: "日付と摘要を入力してください" });
  if (!(amount > 0)) back(path, { error: "金額は1円以上にしてください" });
  if (dr === cr) back(path, { error: "借方と貸方に同じ科目は使えません" });
  const t = taxChoice(f);
  let lines: PostLine[] = [{ code: dr, debit: amount }, { code: cr, credit: amount }];
  if (t.taxIncluded) {
    // 費用・資産なら仮払消費税、収益なら仮受消費税に分ける
    const accs = await db.account.findMany({ where: { companyId: s.cid, code: { in: [dr, cr] } }, select: { code: true, type: true } });
    const type = (c: string) => accs.find((a) => a.code === c)?.type;
    const { net, tax } = splitTax(amount, t.taxRate), taxRate = t.taxRate;
    if (type(cr) === "REVENUE") lines = [{ code: dr, debit: amount }, { code: cr, credit: net, taxRate }, { code: ACC.taxReceived, credit: tax, taxRate }];
    else if (type(dr) === "EXPENSE" || ["141", "161"].includes(dr)) lines = [{ code: dr, debit: net, taxRate }, { code: ACC.taxPaid, debit: tax, taxRate }, { code: cr, credit: amount }];
    else back(path, { error: "消費税を分けられるのは、借方が費用・商品・固定資産のときか、貸方が売上などの収益のときだけです" });
  }
  await db.$transaction((tx) => postJournal(tx, s.cid, { date: parseYmd(date), memo, source: "手入力", lines }));
  await audit(s, `仕訳を入力 ${amount.toLocaleString()}円`, memo);
  back(path, { ok: "仕訳を登録しました" });
}
