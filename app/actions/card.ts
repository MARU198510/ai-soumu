"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { back, int, str } from "@/lib/action";
import { OpError } from "@/lib/errors";
import { ISSUERS, ParseError, parseCardStatement, type CardMapping } from "@/lib/card/parse";
import { applySureCard, ignoreCardTxn, importCardTxns, postCardTxn, undoCardTxn } from "@/lib/card/ops";
import { parseDate } from "@/lib/bank/parse";

const P = "/cards";
function fail(e: unknown, path = P): never {
  if (e instanceof OpError || e instanceof ParseError) back(path, { error: e.message });
  throw e;
}

export async function cardImport(f: FormData) {
  const s = await requireAdmin();
  const file = f.get("file");
  if (!(file instanceof File) || !file.size) back(P, { error: "カード明細のファイルを選んでください" });
  if (file.size > 10 * 1024 * 1024) back(P, { error: "ファイルが大きすぎます（10MBまで）" });
  const col = (k: string) => { const n = int(f, k); return Number.isFinite(n) && n > 0 ? n - 1 : undefined; };
  const mapping: CardMapping | undefined = col("mDate") !== undefined
    ? { header: col("mHeader") ?? -1, date: col("mDate"), amount: col("mAmount"), pay: col("mPay"), merchant: str(f, "mDesc").split(/[,、\s]+/).map(Number).filter((n) => n > 0).map((n) => n - 1) }
    : undefined;
  let cardId = str(f, "cardId");
  const payDateIn = str(f, "payDate");
  let msg = "";
  try {
    const parsed = parseCardStatement(new Uint8Array(await file.arrayBuffer()), { mapping, fileName: file.name });
    if (!cardId) {
      const issuer = str(f, "issuer") || parsed.issuer || "other";
      const name = str(f, "newName") || `${ISSUERS[issuer]?.label ?? "カード"}${parsed.last4 ? ` ${parsed.last4}` : ""}`;
      const payDay = int(f, "payDay");
      cardId = (await db.cardAccount.create({ data: { companyId: s.cid, name, issuer, last4: parsed.last4, payDay: payDay >= 1 && payDay <= 31 ? payDay : ISSUERS[issuer]?.payDay || null } })).id;
    }
    const payDate = payDateIn ? parseDate(payDateIn) : parsed.payDate;
    const r = await importCardTxns(s.cid, cardId, parsed.txns, payDate);
    msg = `カード明細 ${r.added} 件を取り込みました${r.dup ? `（取り込み済みの ${r.dup} 件は飛ばしました）` : ""}。${r.installments ? `分割払いの2回目以降 ${r.installments} 件は「仕訳しない」にしました（引落しの照合には使います）。` : ""}${parsed.warnings.join("。")}`;
    await audit(s, "カード明細の取り込み", `${file.name} ${r.added}件`);
  } catch (e) { fail(e); }
  back(P, { ok: msg });
}

export async function cardApply(f: FormData) {
  const s = await requireAdmin();
  const id = str(f, "id");
  const how = str(f, "how");
  const ret = str(f, "ret") || P;
  try {
    if (how === "account") {
      await postCardTxn(s.cid, id, str(f, "code"), { taxIncluded: f.get("tax") === "on" || f.get("tax") === "1", memo: str(f, "memo"), remember: f.get("remember") === "on" || f.get("remember") === "1" });
      await audit(s, "カード明細から仕訳", str(f, "code"));
    } else if (how === "ignore") {
      await ignoreCardTxn(s.cid, id, str(f, "note"));
    } else back(ret, { error: "処理を選んでください" });
  } catch (e) { fail(e, ret); }
  back(ret, { ok: "処理しました" });
}

export async function cardUndo(f: FormData) {
  const s = await requireAdmin();
  const ret = str(f, "ret") || P;
  try { await undoCardTxn(s.cid, str(f, "id")); } catch (e) { fail(e, ret); }
  await audit(s, "カード明細の処理を取り消し", str(f, "id"));
  back(ret, { ok: "未処理に戻しました" });
}

export async function cardApplySure() {
  const s = await requireAdmin();
  const r = await applySureCard(s.cid);
  await audit(s, "カード明細をまとめて処理", `${r.n}件`);
  back(P, r.errors.length ? { error: `${r.n} 件を処理しました。処理できなかったもの：${r.errors.slice(0, 3).join(" / ")}` } : { ok: r.n ? `${r.n} 件をまとめて処理しました` : "まとめて処理できる明細はありませんでした" });
}

export async function cardSave(f: FormData) {
  const s = await requireAdmin();
  const id = str(f, "id");
  const name = str(f, "name");
  if (!name) back(P, { error: "カードの名前を入力してください" });
  const issuer = ISSUERS[str(f, "issuer")] ? str(f, "issuer") : "other";
  const payDay = int(f, "payDay");
  const data = { name, issuer, last4: str(f, "last4").replace(/\D/g, "").slice(-4) || null, payDay: payDay >= 1 && payDay <= 31 ? payDay : null, bankKeyword: str(f, "bankKeyword") || null };
  if (id) await db.cardAccount.updateMany({ where: { id, companyId: s.cid }, data });
  else await db.cardAccount.create({ data: { ...data, payDay: data.payDay ?? (ISSUERS[issuer].payDay || null), companyId: s.cid } });
  await audit(s, id ? "カードを変更" : "カードを追加", name);
  back(P, { ok: "保存しました" });
}

export async function cardArchive(f: FormData) {
  const s = await requireAdmin();
  const c = await db.cardAccount.findFirst({ where: { id: str(f, "id"), companyId: s.cid } });
  if (!c) back(P, { error: "カードが見つかりません" });
  await db.cardAccount.update({ where: { id: c.id }, data: { archived: !c.archived } });
  back(P, { ok: c.archived ? "使うカードに戻しました" : "使わないカードにしました" });
}
