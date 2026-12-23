import "server-only";
import { db, lockRow } from "../db";
import { ACC, ensureDefaultAccounts, postJournal } from "../accounts";
import { OpError } from "../errors";
import { keywordOf, norm, splitTax, type Rule } from "../bank/match";
import { ISSUERS, type CardRow } from "./parse";
import { suggestCard, type CardBill, type CardSuggestion } from "./match";

export const CARD_SRC = "カード明細";

const jstDay = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

/** 引落日（カードの設定の引落日から、利用日の翌月で計算。締め日はカード会社ごとに違うので目安） */
export function guessPayDate(use: Date, payDay: number | null | undefined) {
  if (!payDay) return null;
  const j = new Date(use.getTime() + 9 * 3600_000);
  const y = j.getUTCFullYear(), m = j.getUTCMonth() + 1; // 翌月
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(payDay, days)) - 9 * 3600_000);
}

/** カードの銀行明細の言葉（設定＋カード会社の既定） */
export function cardKeywords(card: { issuer: string; bankKeyword: string | null; name: string }) {
  const own = (card.bankKeyword ?? "").split(/[,、\s]+/).filter(Boolean);
  return [...new Set([...own, ...(ISSUERS[card.issuer]?.bank ?? [])].map((k) => norm(k)).filter((k) => k.length >= 2))];
}

/** 明細を取り込む。同じ明細は二重に入らない。分割払いの2回目以降は「仕訳しない」で入れる（経費は初回に計上） */
export async function importCardTxns(cid: string, cardId: string, rows: CardRow[], payDate: Date | null) {
  const card = await db.cardAccount.findFirst({ where: { id: cardId, companyId: cid } });
  if (!card) throw new OpError("カードが見つかりません");
  const pd = (r: CardRow) => r.payDate ?? payDate ?? guessPayDate(r.date, card.payDay);
  const prev = await db.cardTxn.findMany({ where: { cardId, baseKey: { in: rows.map((r) => r.baseKey) } }, select: { baseKey: true, dedupeKey: true } });
  const prevBase = new Set(prev.map((p) => p.baseKey));
  const data = rows.map((r) => {
    const p = pd(r);
    const dedupeKey = `${r.baseKey}|${p ? jstDay(p) : "-"}`;
    const later = prevBase.has(r.baseKey) && !prev.some((x) => x.dedupeKey === dedupeKey) && r.payAmount !== r.amount;
    return {
      companyId: cid, cardId, date: r.date, amount: r.amount, payAmount: r.payAmount, payDate: p, merchant: r.merchant, userName: r.userName, overseas: r.overseas,
      baseKey: r.baseKey, dedupeKey,
      ...(later ? { status: "IGNORED" as const, note: "分割払いの2回目以降（経費は初回に計上済み）" } : {}),
    };
  });
  const res = await db.cardTxn.createMany({ data, skipDuplicates: true });
  return { added: res.count, dup: rows.length - res.count, installments: data.filter((d) => d.status === "IGNORED").length };
}

export async function loadRules(cid: string): Promise<Rule[]> {
  const rules = await db.bankRule.findMany({ where: { companyId: cid, direction: "out" }, orderBy: [{ hits: "desc" }] });
  return rules.map((r) => ({ id: r.id, keyword: r.keyword, direction: "out", accountCode: r.accountCode, taxIncluded: r.taxIncluded, taxRate: r.taxRate }));
}

export async function cardSuggestions(cid: string, txns: { id: string; merchant: string; amount: number; overseas: boolean }[]) {
  const rules = await loadRules(cid);
  return new Map<string, CardSuggestion | null>(txns.map((t) => [t.id, suggestCard(t, rules)]));
}

/** カード明細から仕訳を作る（利用：費用／未払金、返品：未払金／費用） */
export async function postCardTxn(cid: string, id: string, code: string, opts: { taxIncluded?: boolean; taxRate?: number; memo?: string; remember?: boolean } = {}) {
  return db.$transaction(async (tx) => {
    await ensureDefaultAccounts(tx, cid);
    await lockRow(tx, "CardTxn", id);
    const t = await tx.cardTxn.findFirst({ where: { id, companyId: cid }, include: { card: { select: { name: true } } } });
    if (!t) throw new OpError("明細が見つかりません");
    if (t.status !== "NEW") throw new OpError("この明細はすでに処理済みです");
    if (code === ACC.accrued || code === ACC.cash) throw new OpError("相手の勘定科目に「未払金」「現金預金」は選べません。仕訳が要らないものは「仕訳しない」にしてください");
    const acc = await tx.account.findFirst({ where: { companyId: cid, code } });
    if (!acc) throw new OpError("勘定科目を選んでください");
    const amt = Math.abs(t.amount);
    const taxable = !!opts.taxIncluded && (acc.type === "EXPENSE" || acc.type === "ASSET");
    const { net, tax } = taxable ? splitTax(amt, opts.taxRate) : { net: amt, tax: 0 };
    const rate = taxable ? opts.taxRate ?? 10 : null;
    const memo = (opts.memo?.trim() || t.merchant).slice(0, 120);
    const lines = t.amount > 0
      ? [{ code, debit: net, taxRate: rate }, { code: ACC.taxPaid, debit: tax, taxRate: rate }, { code: ACC.accrued, credit: amt }]
      : [{ code: ACC.accrued, debit: amt }, { code, credit: net, taxRate: rate }, { code: ACC.taxPaid, credit: tax, taxRate: rate }];
    const j = await postJournal(tx, cid, { date: t.date, memo: `${t.amount < 0 ? "返品・取消 " : ""}${memo}（${t.card.name}）`, source: CARD_SRC, sourceRef: t.id, lines });
    await tx.cardTxn.update({ where: { id: t.id }, data: { status: "POSTED", journalId: j?.id ?? null, note: `${acc.name}${tax ? `（消費税${rate}% ${tax.toLocaleString()}円）` : ""}で仕訳` } });
    if (opts.remember) {
      const keyword = keywordOf(t.merchant);
      if (keyword.length >= 2) {
        await tx.bankRule.upsert({
          where: { companyId_keyword_direction: { companyId: cid, keyword, direction: "out" } },
          create: { companyId: cid, keyword, direction: "out", accountCode: code, taxIncluded: taxable, taxRate: rate ?? 10, hits: 1 },
          update: { accountCode: code, taxIncluded: taxable, taxRate: rate ?? 10, hits: { increment: 1 } },
        });
      }
    }
  });
}

export async function ignoreCardTxn(cid: string, id: string, note?: string) {
  const t = await db.cardTxn.findFirst({ where: { id, companyId: cid } });
  if (!t) throw new OpError("明細が見つかりません");
  if (t.status !== "NEW") throw new OpError("この明細はすでに処理済みです");
  const r = await db.cardTxn.updateMany({ where: { id, companyId: cid, status: "NEW" }, data: { status: "IGNORED", note: note?.trim() || "仕訳しない" } });
  if (!r.count) throw new OpError("この明細はすでに処理済みです");
}

export async function undoCardTxn(cid: string, id: string) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "CardTxn", id);
    const t = await tx.cardTxn.findFirst({ where: { id, companyId: cid } });
    if (!t) throw new OpError("明細が見つかりません");
    if (t.status === "POSTED" && t.journalId) await tx.journalEntry.deleteMany({ where: { id: t.journalId, companyId: cid, source: CARD_SRC } });
    await tx.cardTxn.update({ where: { id }, data: { status: "NEW", journalId: null, note: null } });
  });
}

/** 「確実」な提案（覚えたルール）をまとめて処理する */
export async function applySureCard(cid: string) {
  const txns = await db.cardTxn.findMany({ where: { companyId: cid, status: "NEW" }, orderBy: { date: "asc" }, take: 500 });
  const sug = await cardSuggestions(cid, txns);
  let n = 0;
  const errors: string[] = [];
  for (const t of txns) {
    const s = sug.get(t.id);
    if (!s?.sure) continue;
    try {
      await postCardTxn(cid, t.id, s.accountCode, { taxIncluded: s.taxIncluded, taxRate: s.taxRate, remember: true });
      n++;
    } catch (e) {
      if (e instanceof OpError) errors.push(`${t.merchant}: ${e.message}`);
      else throw e;
    }
  }
  return { n, errors };
}

/** 引落しがまだ確認できていない請求（カード・引落日ごとの合計） */
export async function openBills(cid: string): Promise<CardBill[]> {
  const [cards, groups] = await Promise.all([
    db.cardAccount.findMany({ where: { companyId: cid } }),
    db.cardTxn.groupBy({ by: ["cardId", "payDate"], where: { companyId: cid, settledBy: null }, _sum: { payAmount: true }, _count: true }),
  ]);
  const byId = new Map(cards.map((c) => [c.id, c]));
  return groups.filter((g) => byId.has(g.cardId)).map((g) => {
    const c = byId.get(g.cardId)!;
    return { cardId: c.id, cardName: c.name, keywords: cardKeywords(c), payDate: g.payDate, total: g._sum.payAmount ?? 0, count: g._count };
  }).filter((b) => b.total > 0);
}
