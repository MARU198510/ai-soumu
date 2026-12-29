"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { back, int, str, taxChoice } from "@/lib/action";
import { OpError } from "@/lib/errors";
import { ParseError, parseStatement, type Mapping } from "@/lib/bank/parse";
import { applyAccount, applyCardPayment, applyInvoice, applyJournal, applySure, fillAccountInfo, ignoreTxn, importTxns, undoTxn } from "@/lib/bank/ops";
import { closeStaleQuietly } from "@/lib/pay/ops";
import { syncGmo } from "@/lib/bank/gmo";

const P = "/bank";
const S = "/bank/settings";
function fail(e: unknown, path = P): never {
  if (e instanceof OpError || e instanceof ParseError) back(path, { error: e.message });
  throw e;
}

export async function bankImport(f: FormData) {
  const s = await requireAdmin();
  const file = f.get("file");
  if (!(file instanceof File) || !file.size) back(P, { error: "明細のファイルを選んでください" });
  if (file.size > 10 * 1024 * 1024) back(P, { error: "ファイルが大きすぎます（10MBまで）" });
  let accountId = str(f, "accountId");
  const col = (k: string) => { const n = int(f, k); return Number.isFinite(n) && n > 0 ? n - 1 : undefined; };
  const mapping: Mapping | undefined = col("mDate") !== undefined
    ? { header: col("mHeader") ?? -1, date: col("mDate"), deposit: col("mIn"), withdrawal: col("mOut"), amount: col("mAmount"), desc: str(f, "mDesc").split(/[,、\s]+/).map(Number).filter((n) => n > 0).map((n) => n - 1), balance: col("mBalance") }
    : undefined;
  let msg = "";
  try {
    const parsed = parseStatement(new Uint8Array(await file.arrayBuffer()), mapping);
    if (!accountId) {
      const name = str(f, "newName") || [parsed.bankName, parsed.kind, parsed.number].filter(Boolean).join(" ") || file.name.replace(/\.[^.]+$/, "");
      accountId = (await db.bankAccount.create({ data: { companyId: s.cid, name, provider: "file" } })).id;
    }
    await fillAccountInfo(s.cid, accountId, parsed);
    const r = await importTxns(s.cid, accountId, parsed.txns, { balance: parsed.closingBalance });
    msg = `${parsed.format === "zengin" ? "全銀形式" : "CSV"}の明細 ${r.added} 件を取り込みました${r.dup ? `（取り込み済みの ${r.dup} 件は飛ばしました）` : ""}。${parsed.warnings.join("。")}`;
    await audit(s, "銀行明細の取り込み", `${file.name} ${r.added}件`);
  } catch (e) { fail(e); }
  back(P, { ok: msg });
}

export async function bankApply(f: FormData) {
  const s = await requireAdmin();
  const id = str(f, "id");
  const how = str(f, "how");
  const ret = str(f, "ret") || P;
  try {
    if (how === "invoice") {
      const inv = await applyInvoice(s.cid, id, str(f, "invoiceId"), { fee: Math.max(0, int(f, "fee") || 0), rememberPayer: f.get("rememberPayer") === "on" || f.get("rememberPayer") === "1" });
      await audit(s, "銀行入金の消込", inv.number);
      await closeStaleQuietly(s.cid);
    } else if (how === "account") {
      await applyAccount(s.cid, id, str(f, "code"), { ...taxChoice(f), memo: str(f, "memo"), remember: f.get("remember") === "on" || f.get("remember") === "1" });
      await audit(s, "銀行明細から仕訳", str(f, "code"));
    } else if (how === "card") {
      const pd = str(f, "payDate");
      await applyCardPayment(s.cid, id, str(f, "cardId"), pd === "upto" ? "upto" : pd ? new Date(pd) : null);
      await audit(s, "カード代金の引落しを仕訳", str(f, "cardId"));
    } else if (how === "journal") {
      await applyJournal(s.cid, id, str(f, "journalId"));
    } else if (how === "ignore") {
      await ignoreTxn(s.cid, id, str(f, "note"));
    } else back(ret, { error: "処理を選んでください" });
  } catch (e) { fail(e, ret); }
  back(ret, { ok: "処理しました" });
}

export async function bankUndo(f: FormData) {
  const s = await requireAdmin();
  const ret = str(f, "ret") || P;
  try { await undoTxn(s.cid, str(f, "id")); } catch (e) { fail(e, ret); }
  await audit(s, "銀行明細の処理を取り消し", str(f, "id"));
  back(ret, { ok: "未処理に戻しました" });
}

export async function bankApplySure() {
  const s = await requireAdmin();
  const r = await applySure(s.cid);
  await audit(s, "銀行明細をまとめて処理", `${r.n}件`);
  await closeStaleQuietly(s.cid);
  back(P, r.errors.length ? { error: `${r.n} 件を処理しました。処理できなかったもの：${r.errors.slice(0, 3).join(" / ")}` } : { ok: r.n ? `${r.n} 件をまとめて処理しました` : "まとめて処理できる明細はありませんでした" });
}

export async function bankSync() {
  const s = await requireAdmin();
  let msg = "";
  try {
    const r = await syncGmo(s.cid);
    msg = `銀行から ${r.accounts} 口座の残高と、新しい明細 ${r.added} 件を取り込みました`;
  } catch (e) { fail(e); }
  back(P, { ok: msg });
}

export async function bankSaveAccount(f: FormData) {
  const s = await requireAdmin();
  const id = str(f, "id");
  const name = str(f, "name");
  if (!name) back(S, { error: "口座の名前を入力してください" });
  const data = { name, bankName: str(f, "bankName") || null, branchName: str(f, "branchName") || null, kind: str(f, "kind") || null, number: str(f, "number") || null };
  const bal = str(f, "balance");
  const balance = bal ? int(f, "balance") : NaN;
  const balData = Number.isFinite(balance) ? { balance, balanceAt: new Date() } : {};
  if (id) await db.bankAccount.updateMany({ where: { id, companyId: s.cid }, data: { ...data, ...balData } });
  else await db.bankAccount.create({ data: { ...data, ...balData, companyId: s.cid } });
  await audit(s, id ? "銀行口座を変更" : "銀行口座を追加", name);
  back(S, { ok: "保存しました" });
}

export async function bankArchiveAccount(f: FormData) {
  const s = await requireAdmin();
  const id = str(f, "id");
  const a = await db.bankAccount.findFirst({ where: { id, companyId: s.cid } });
  if (!a) back(S, { error: "口座が見つかりません" });
  await db.bankAccount.update({ where: { id }, data: { archived: !a.archived } });
  back(S, { ok: a.archived ? "口座を戻しました" : "口座を使わない設定にしました（明細は残ります）" });
}

export async function bankDeleteRule(f: FormData) {
  const s = await requireAdmin();
  await db.bankRule.deleteMany({ where: { id: str(f, "id"), companyId: s.cid } });
  back(S, { ok: "ルールを削除しました" });
}
