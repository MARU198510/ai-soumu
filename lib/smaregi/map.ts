/** スマレジのデータ → AI総務の形への変換（DBに触らない純粋な関数。テストあり） */
import type { SmTransaction } from "./client";
import type { RateTotal } from "../tax";

export const num = (v: string | number | null | undefined) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export type MappedLine = { smProductId: string | null; code: string | null; name: string; qty: number; unitPrice: number; taxRate: number; smCost: number | null };
export type MappedSale = {
  extId: string;
  number: string;
  storeId: string;
  soldAt: Date;
  cashier: string;
  method: string;
  subtotal: number; // 税抜
  tax: number;
  total: number; // 税込（返品はマイナス）
  cashPart: number; // 現金で受け取った分（残りはカード・QRなど → 売掛金）
  received: number;
  change: number;
  lines: MappedLine[];
};

/** 取り込む対象か：通常の売上（取引区分 1）だけ。入金・出金・預り金などは売上ではない */
export function txKind(t: SmTransaction): "sale" | "cancelled" | "skip" {
  if ((t.transactionHeadDivision ?? "1") !== "1") return "skip";
  if (t.cancelDivision === "1" || t.disposeDivision === "1") return "cancelled";
  return "sale";
}

export function mapTransaction(t: SmTransaction): MappedSale {
  const total = Math.round(num(t.total));
  const tax = Math.round(num(t.taxInclude) + num(t.taxExclude));
  const cash = Math.round(num(t.cashTotal));
  const credit = Math.round(num(t.creditTotal));
  // 現金分（お釣りを除いた分）。返品（マイナス）のときはマイナス側で同じように扱う
  const cashPart = total >= 0 ? Math.min(Math.max(cash, 0), total) : Math.max(Math.min(cash, 0), total);
  const other = total - cashPart;
  const method = other === 0 ? "現金" : cashPart === 0 ? (credit !== 0 ? "カード" : "その他") : "現金＋カード等";
  const lines: MappedLine[] = (t.details ?? [])
    .map((d) => {
      const qty = Math.round(num(d.quantity));
      const unitPrice = Math.round(num(d.salesPrice ?? d.price));
      return {
        smProductId: d.productId ? String(d.productId) : null,
        code: d.productCode || null,
        name: d.productName || "（商品名なし）",
        qty,
        unitPrice,
        taxRate: d.taxRate != null && d.taxRate !== "" ? Math.round(num(d.taxRate)) : 10,
        smCost: d.cost != null && d.cost !== "" ? num(d.cost) : null,
      };
    })
    .filter((l) => l.qty !== 0);
  const received = method === "現金" ? Math.round(num(t.deposit)) || total : total;
  return {
    extId: String(t.transactionHeadId),
    number: `SR-${t.transactionHeadId}`,
    storeId: String(t.storeId),
    soldAt: new Date(t.transactionDateTime),
    cashier: t.staffName?.trim() || "スマレジ",
    method,
    subtotal: total - tax,
    tax,
    total,
    cashPart,
    received,
    change: method === "現金" ? Math.max(0, received - total) : 0,
    lines,
  };
}

/** 売上の仕訳行（返品はマイナスなので貸借を入れ替える） */
export function saleJournalLines(m: Pick<MappedSale, "total" | "subtotal" | "tax" | "cashPart">, acc: { cash: string; ar: string; sales: string; taxReceived: string }, byRate?: RateTotal[] | null) {
  const sign = m.total < 0 ? -1 : 1;
  const a = (v: number) => v * sign;
  const debit = [
    { code: acc.cash, v: a(m.cashPart) },
    { code: acc.ar, v: a(m.total - m.cashPart) },
  ];
  const credit = byRate
    ? byRate.flatMap((r) => [{ code: acc.sales, v: a(r.net), taxRate: r.rate }, { code: acc.taxReceived, v: a(r.tax), taxRate: r.rate }])
    : [{ code: acc.sales, v: a(m.subtotal) }, { code: acc.taxReceived, v: a(m.tax) }];
  const side = (x: { code: string; v: number; taxRate?: number }[], d: boolean) =>
    x.filter((l) => l.v > 0).map(({ v, ...l }) => (d === (sign > 0) ? { ...l, debit: v } : { ...l, credit: v }));
  return [...side(debit, true), ...side(credit, false)];
}

/** スマレジに送る商品の内容。店頭価格は税込（内税）で送る */
export function productPayload(p: { code: string; name: string; unitPrice: number; unitCost: number; taxRate?: number }, taxIncl: (n: number, rate?: number) => number): SmProductBody {
  const reduced = p.taxRate === 8;
  return {
    productCode: p.code.slice(0, 20), productName: p.name.slice(0, 85), price: String(taxIncl(p.unitPrice, reduced ? 8 : 10)), cost: String(p.unitCost), taxDivision: "0",
    // 軽減税率の商品だけ、部門の設定ではなく商品の軽減税率を使うよう指定する
    ...(reduced ? { useCategoryReduceTax: "0", reduceTaxId: SM_REDUCED } : {}),
  };
}
export type SmProductBody = { productCode: string; productName: string; price: string; cost: string; taxDivision: string; useCategoryReduceTax?: string; reduceTaxId?: string | null };
/** スマレジの軽減税率ID「軽減（特定商品の軽減税率を適用）」 */
const SM_REDUCED = "10000001";
const REDUCED_MARK = "|軽減";
export const productHash = (x: SmProductBody) => [x.productCode, x.productName, x.price, x.cost, x.taxDivision].join("|") + (x.reduceTaxId ? REDUCED_MARK : "");
/** 更新で送る内容。前回は軽減税率で送った商品を標準税率に戻すときは、軽減税率の指定を消す */
export const updateBody = (body: SmProductBody, lastHash: string | null): SmProductBody =>
  !body.reduceTaxId && lastHash?.endsWith(REDUCED_MARK) ? { ...body, useCategoryReduceTax: "0", reduceTaxId: null } : body;
/** スマレジの商品の税率（10000001=軽減、10000003=選択［軽減］） */
export const smTaxRate = (reduceTaxId: string | number | null | undefined) => (["10000001", "10000003"].includes(String(reduceTaxId ?? "")) ? 8 : 10);

/** スマレジ形式の日時（YYYY-MM-DDThh:mm:ss+09:00） */
export function smDate(d: Date) {
  const j = new Date(d.getTime() + 9 * 3600e3);
  return j.toISOString().slice(0, 19) + "+09:00";
}

/** 期間を最大 days 日ずつに分ける（スマレジの検索は31日まで） */
export function splitRange(from: Date, to: Date, days = 30): [Date, Date][] {
  const out: [Date, Date][] = [];
  let a = from;
  while (a < to) {
    const b = new Date(Math.min(to.getTime(), a.getTime() + days * 86400e3));
    out.push([a, b]);
    a = b;
  }
  return out;
}

/** 税込の店頭価格から税抜の単価へ（スマレジから取り込む商品用） */
export function exTax(price: number, taxDivision: string | undefined, rate = 10) {
  return taxDivision === "1" || taxDivision === "2" ? Math.round(price) : Math.round((price * 100) / (100 + rate));
}
