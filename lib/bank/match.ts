/** 銀行明細の照合と仕訳の提案（AIは使わない。名義・金額・日付・ルールで判断） */

export type OpenInvoice = { id: string; number: string; customerId: string; customerName: string; payerName: string | null; rest: number; dueDate: Date };
export type CashJournal = { id: string; date: Date; amount: number; memo: string }; // amount は現金預金の増減（入金プラス）
export type Rule = { id?: string; keyword: string; direction: "in" | "out"; accountCode: string; taxIncluded: boolean; taxRate?: number; label?: string };
export type Payee = { name: string; payeeName: string | null };
export type Txn = { date: Date; amount: number; description: string };

export type Suggestion =
  | { kind: "invoice"; invoiceId: string; number: string; customerId: string; customerName: string; amount: number; fee: number; sure: boolean; reason: string }
  | { kind: "journal"; journalId: string; memo: string; sure: boolean; reason: string }
  | { kind: "account"; accountCode: string; taxIncluded: boolean; taxRate?: number; ruleId?: string; sure: boolean; reason: string }
  | { kind: "card"; cardId: string; cardName: string; payDate: Date | null; total: number; count: number; sure: boolean; reason: string }
  | { kind: "ignore"; sure: boolean; reason: string };

const SMALL: Record<string, string> = { ァ: "ア", ィ: "イ", ゥ: "ウ", ェ: "エ", ォ: "オ", ッ: "ツ", ャ: "ヤ", ュ: "ユ", ョ: "ヨ", ヮ: "ワ", ヵ: "カ", ヶ: "ケ" };
const CORP = /株式会社|有限会社|合同会社|合資会社|合名会社|一般社団法人|一般財団法人|医療法人|社会福祉法人|学校法人|特定非営利活動法人|カブシキガイシヤ|カブシキカイシヤ|ユウゲンガイシヤ|ユウゲンカイシヤ|ゴウドウガイシヤ|ゴウドウカイシヤ|\(カ\)|\(ユ\)|\(ド\)|\(ザイ\)|\(シヤ\)|\(イ\)|\(ガク\)|\(フク\)|\(トク\)|カ\)|\(カ|ユ\)|\(ユ|ド\)|\(ド|イ\)|\(イ|シヤ\)|\(シヤ|ザイ\)|\(ザイ|\(株\)|\(有\)|\(同\)/g;

/** 名義の比較用にそろえる（半角カナ→全角、小さいカナ→大きいカナ、法人の略号・空白・記号を除く） */
export function norm(s: string): string {
  return s
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[ァィゥェォッャュョヮヵヶ]/g, (c) => SMALL[c])
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[ぁぃぅぇぉっゃゅょゎ]/g, (c) => SMALL[String.fromCharCode(c.charCodeAt(0) + 0x60)] ?? c)
    .replace(CORP, "")
    .replace(/[\s　・,，.。、()（）「」\-‐－ー―ｰ_/\\'"]/g, "");
}

/** ルールの言葉にする部分（日付や番号などの数字を除いたもの） */
export function keywordOf(description: string): string {
  return norm(description.normalize("NFKC").replace(/\d+\s*(月|ガツ)?\s*(分|ブン)?/g, "")).replace(/\d+/g, "").slice(0, 24);
}

const has = (hay: string, needle: string | null | undefined) => {
  const n = needle ? norm(needle) : "";
  return n.length >= 2 && hay.includes(n);
};
/** カナや英字だけの会社名なら、摘要のカナと比べられる */
const comparableName = (name: string) => {
  const n = norm(name);
  return /^[ア-ンヴA-Z0-9&]+$/.test(n) ? n : "";
};

/** よくある取引の初期ルール（会社ごとのルールが優先） */
export const BUILTIN_RULES: Rule[] = [
  { keyword: "テスウリヨウ", direction: "out", accountCode: "661", taxIncluded: true, label: "振込手数料" },
  { keyword: "手数料", direction: "out", accountCode: "661", taxIncluded: true, label: "手数料" },
  { keyword: "リソク", direction: "in", accountCode: "421", taxIncluded: false, label: "預金利息" },
  { keyword: "利息", direction: "in", accountCode: "421", taxIncluded: false, label: "預金利息" },
  { keyword: "デンリヨク", direction: "out", accountCode: "631", taxIncluded: true, label: "電気料金" },
  { keyword: "電力", direction: "out", accountCode: "631", taxIncluded: true, label: "電気料金" },
  { keyword: "デンキ", direction: "out", accountCode: "631", taxIncluded: true, label: "電気料金" },
  { keyword: "ガス", direction: "out", accountCode: "631", taxIncluded: true, label: "ガス料金" },
  { keyword: "スイドウ", direction: "out", accountCode: "631", taxIncluded: true, label: "水道料金" },
  { keyword: "水道", direction: "out", accountCode: "631", taxIncluded: true, label: "水道料金" },
  { keyword: "NTT", direction: "out", accountCode: "641", taxIncluded: true, label: "通信費" },
  { keyword: "エヌテイテイ", direction: "out", accountCode: "641", taxIncluded: true, label: "通信費" },
  { keyword: "ソフトバンク", direction: "out", accountCode: "641", taxIncluded: true, label: "通信費" },
  { keyword: "KDDI", direction: "out", accountCode: "641", taxIncluded: true, label: "通信費" },
  { keyword: "ドコモ", direction: "out", accountCode: "641", taxIncluded: true, label: "通信費" },
  { keyword: "ヤチン", direction: "out", accountCode: "621", taxIncluded: true, label: "家賃" },
  { keyword: "家賃", direction: "out", accountCode: "621", taxIncluded: true, label: "家賃" },
  { keyword: "チンリヨウ", direction: "out", accountCode: "621", taxIncluded: true, label: "賃料" },
  { keyword: "ゼイムシヨ", direction: "out", accountCode: "231", taxIncluded: false, label: "源泉所得税の納付" },
  { keyword: "シヤカイホケン", direction: "out", accountCode: "221", taxIncluded: false, label: "社会保険料の納付" },
  { keyword: "ネンキン", direction: "out", accountCode: "221", taxIncluded: false, label: "社会保険料の納付" },
  { keyword: "カ-ド", direction: "out", accountCode: "221", taxIncluded: false, label: "カードの引き落とし" },
  { keyword: "カード", direction: "out", accountCode: "221", taxIncluded: false, label: "カードの引き落とし" },
].map((r) => ({ ...r, direction: r.direction as "in" | "out", keyword: norm(r.keyword) || r.keyword }));

const ATM = /ATM|ゲンキン|現金/;

export function suggest(
  t: Txn,
  ctx: { invoices: OpenInvoice[]; journals: CashJournal[]; rules: Rule[]; suppliers?: Payee[]; usedJournalIds?: Set<string>; usedInvoiceIds?: Set<string> },
): Suggestion[] {
  const out: Suggestion[] = [];
  const d = norm(t.description);
  const dir = t.amount > 0 ? "in" : "out";
  const amt = Math.abs(t.amount);

  if (dir === "in") {
    const invs = ctx.invoices.filter((i) => !ctx.usedInvoiceIds?.has(i.id));
    const named = (i: OpenInvoice) => has(d, i.payerName) || (!!comparableName(i.customerName) && d.includes(comparableName(i.customerName))) || d.includes(norm(i.number));
    const exact = invs.filter((i) => i.rest === amt);
    const exactNamed = exact.filter(named);
    // 振込手数料を差し引いて振り込まれた（残額との差が1,000円以下）
    const feeNamed = invs.filter((i) => i.rest > amt && i.rest - amt <= 1000 && named(i));
    const inv = (i: OpenInvoice, sure: boolean, reason: string, fee = 0): Suggestion => ({ kind: "invoice", invoiceId: i.id, number: i.number, customerId: i.customerId, customerName: i.customerName, amount: amt, fee, sure, reason });
    if (exactNamed.length === 1) out.push(inv(exactNamed[0], true, "振込名義と金額が請求書と一致"));
    else if (exactNamed.length > 1) {
      const first = [...exactNamed].sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
      first.forEach((i, k) => out.push(inv(i, false, k === 0 ? "名義と金額が一致（同じ金額の請求書が複数。期日の早いもの）" : "名義と金額が一致")));
    }
    feeNamed.forEach((i) => out.push(inv(i, false, `名義が一致。残額との差 ${(i.rest - amt).toLocaleString()}円 を振込手数料として処理`, i.rest - amt)));
    if (!exactNamed.length) {
      const sorted = [...exact].sort((a, b) => Math.abs(a.dueDate.getTime() - t.date.getTime()) - Math.abs(b.dueDate.getTime() - t.date.getTime()));
      sorted.slice(0, 3).forEach((i) => out.push(inv(i, false, exact.length === 1 ? "金額が一致（名義は確認してください）" : "金額が一致（同じ金額の請求書が複数）")));
    }
    // 名義だけ一致（一部入金の可能性）
    invs.filter((i) => named(i) && i.rest > amt + 1000).forEach((i) => out.push(inv(i, false, `名義が一致（残額 ${i.rest.toLocaleString()}円 の一部入金）`)));
  }

  // すでに帳簿にある入出金（給与・賞与・手入力の入金など）
  const near = ctx.journals.filter((j) => !ctx.usedJournalIds?.has(j.id) && j.amount === t.amount && (t.date.getTime() - j.date.getTime()) / 86400_000 >= -7 && (t.date.getTime() - j.date.getTime()) / 86400_000 <= 10);
  near.sort((a, b) => Math.abs(a.date.getTime() - t.date.getTime()) - Math.abs(b.date.getTime() - t.date.getTime()));
  near.slice(0, 3).forEach((j, k) => out.push({ kind: "journal", journalId: j.id, memo: j.memo, sure: near.length === 1 && k === 0, reason: "同じ金額の入出金がすでに帳簿にあります" }));

  if (dir === "out") {
    const sup = (ctx.suppliers ?? []).find((s) => has(d, s.payeeName) || (!!comparableName(s.name) && d.includes(comparableName(s.name))));
    if (sup) out.push({ kind: "account", accountCode: "211", taxIncluded: false, sure: true, reason: `仕入先「${sup.name}」への支払（買掛金）` });
  }

  const rule = ctx.rules.find((r) => r.direction === dir && r.keyword && d.includes(r.keyword)) ?? BUILTIN_RULES.find((r) => r.direction === dir && d.includes(r.keyword));
  if (rule) out.push({ kind: "account", accountCode: rule.accountCode, taxIncluded: rule.taxIncluded, taxRate: rule.taxRate, ruleId: rule.id, sure: !!rule.id, reason: rule.id ? "前回と同じ処理（覚えたルール）" : `よくある取引（${rule.label}）` });

  if (ATM.test(d)) out.push({ kind: "ignore", sure: false, reason: "ATMの入出金は現金と預金の間の移動なので、仕訳しません" });

  // 確実なものを先に
  return out.sort((a, b) => Number(b.sure) - Number(a.sure));
}

/** 税込金額を本体と消費税に分ける */
export function splitTax(gross: number, rate = 10) {
  const tax = Math.floor((gross * rate) / (100 + rate));
  return { net: gross - tax, tax };
}
