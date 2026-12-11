"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { back, int, str } from "@/lib/action";
import { postJournal } from "@/lib/accounts";
import { parseYmd } from "@/lib/format";

export async function manualJournal(f: FormData) {
  const s = await requireAdmin();
  const date = str(f, "date"), memo = str(f, "memo"), dr = str(f, "dr"), cr = str(f, "cr"), amount = int(f, "amount");
  const path = "/accounting?tab=journal";
  if (!date || !memo) back(path, { error: "日付と摘要を入力してください" });
  if (!(amount > 0)) back(path, { error: "金額は1円以上にしてください" });
  if (dr === cr) back(path, { error: "借方と貸方に同じ科目は使えません" });
  await db.$transaction((tx) => postJournal(tx, s.cid, { date: parseYmd(date), memo, source: "手入力", lines: [{ code: dr, debit: amount }, { code: cr, credit: amount }] }));
  await audit(s, `仕訳を入力 ${amount.toLocaleString()}円`, memo);
  back(path, { ok: "仕訳を登録しました" });
}
