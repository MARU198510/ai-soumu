/** オンライン決済の仕訳と、支払いリンクの内容（DBに触らない純粋な関数。テストあり） */
import { ACC, type PostLine } from "../accounts";
import type { RateTotal } from "../tax";
import type { BalanceTxn, Params } from "./client";

export const MIN_YEN = 50;
export const KONBINI = { min: 120, max: 300_000 };
export const PAYPAY_MAX = 1_000_000;

export type Kind = "charge" | "refund" | "payout" | "payoutBack" | "fee" | "tax" | "other";
export function kindOf(type: string): Kind {
  if (type === "charge" || type === "payment") return "charge";
  if (type === "refund" || type === "payment_refund") return "refund";
  if (type === "payout") return "payout";
  if (type === "payout_failure" || type === "payout_cancel") return "payoutBack";
  if (type === "stripe_fee") return "fee";
  if (type === "tax_fee") return "tax";
  return "other";
}

export const METHOD: Record<string, string> = { card: "カード", card_present: "カード", konbini: "コンビニ", paypay: "PayPay", link: "Link" };
export const methodName = (t?: string) => (t ? METHOD[t] ?? t : "オンライン");

/** プラスなら借方、マイナスなら貸方 */
export const dr = (code: string, amount: number, taxRate?: number): PostLine => (amount >= 0 ? { code, debit: amount, taxRate } : { code, credit: -amount, taxRate });
export const cr = (code: string, amount: number, taxRate?: number) => dr(code, -amount, taxRate);

/** 手数料のうち消費税（Stripe は手数料の内訳に tax として分けて返す） */
export const feeTaxOf = (t: Pick<BalanceTxn, "fee_details">) => t.fee_details.filter((f) => f.type === "tax").reduce((a, f) => a + f.amount, 0);

/** 決済手数料：支払手数料・仮払消費税／未収入金（返ってきた手数料は逆） */
export function feeLines(fee: number, tax: number): PostLine[] {
  if (!fee) return [];
  const rate = tax ? 10 : undefined;
  return [dr(ACC.fee, fee - tax, rate), dr(ACC.taxPaid, tax, rate), cr(ACC.gateway, fee)];
}

/** 会計の一部だけ返金したとき、税率ごとの売上の割合で分ける。合計は必ず refund と一致する */
export function splitRefund(byRate: RateTotal[], refund: number) {
  const total = byRate.reduce((a, r) => a + r.total, 0);
  let left = refund;
  return byRate.map((r, i) => {
    const gross = i === byRate.length - 1 ? left : Math.min(left, Math.round((refund * r.total) / total));
    left -= gross;
    const tax = Math.floor((gross * r.rate) / (100 + r.rate));
    return { rate: r.rate, net: gross - tax, tax };
  });
}

/** 支払いに使える方法。使えない金額の方法は外す */
export function methodsFor(kind: "invoice" | "pos", amount: number, on: { konbini: boolean; paypay: boolean }) {
  const m = ["card"];
  if (kind === "invoice" && on.konbini && amount >= KONBINI.min && amount <= KONBINI.max) m.push("konbini");
  if (kind === "pos" && on.paypay && amount <= PAYPAY_MAX) m.push("paypay"); // PayPay は消費者向けの支払いだけ（事業者間は不可）
  return m;
}

export function linkParams(a: { id: string; name: string; amount: number; methods: string[]; thanks: string }): Params {
  const metadata = { ai_soumu_payment: a.id };
  return {
    line_items: [{ quantity: 1, price_data: { currency: "jpy", unit_amount: a.amount, product_data: { name: a.name } } }],
    payment_method_types: a.methods,
    restrictions: { completed_sessions: { limit: 1 } },
    metadata,
    payment_intent_data: { metadata, description: a.name },
    after_completion: { type: "hosted_confirmation", hosted_confirmation: { custom_message: a.thanks } },
    inactive_message: "このお支払いページは終了しました。すでにお支払い済みか、金額が変わった可能性があります。発行元にお問い合わせください。",
  };
}
