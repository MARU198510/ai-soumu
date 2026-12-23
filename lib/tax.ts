/** 消費税の税率と、税率ごとの計算（DBに触らない。画面・サーバーの両方で使う） */
export const TAX_RATES = [10, 8] as const;
export const REDUCED = 8;
export const isTaxRate = (n: number) => (TAX_RATES as readonly number[]).includes(n);
export const rateLabel = (rate: number) => (rate === REDUCED ? "8%（軽減）" : `${rate}%`);

export const taxIncluded = (price: number, rate = 10) => Math.floor((price * (100 + rate)) / 100);

/** レジでの税率。軽減税率の商品も、店内飲食（外食）なら標準税率になる */
export const saleRate = (productRate: number, eatIn: boolean) => (eatIn && productRate === REDUCED ? 10 : productRate);

export type RateTotal = { rate: number; total: number; tax: number; net: number };

/** 税込（内税）の明細を税率ごとに合計し、税率ごとに1回だけ端数処理（切り捨て）する */
export function posTotals(lines: { qty: number; unitPrice: number; taxRate?: number }[]) {
  const m = new Map<number, number>();
  for (const l of lines) m.set(l.taxRate ?? 10, (m.get(l.taxRate ?? 10) ?? 0) + l.qty * l.unitPrice);
  const byRate: RateTotal[] = [...m].sort((a, b) => b[0] - a[0]).map(([rate, total]) => {
    const tax = Math.trunc((total * rate) / (100 + rate));
    return { rate, total, tax, net: total - tax };
  });
  const total = byRate.reduce((a, r) => a + r.total, 0), tax = byRate.reduce((a, r) => a + r.tax, 0);
  return { total, tax, subtotal: total - tax, byRate };
}

/** 会計の合計・税額と明細の計算が合うときだけ、税率ごとの内訳を返す（値引きのあるスマレジの会計などは合わないことがある） */
export function splitByRate(lines: { qty: number; unitPrice: number; taxRate?: number }[], total: number, tax: number): RateTotal[] | null {
  const t = posTotals(lines);
  if (t.total !== total || t.tax !== tax) return null;
  return t.byRate.every((r) => r.total * total >= 0) ? t.byRate : null;
}

/** 税抜の金額を税率ごとに合計して消費税を計算（税率ごとに切り捨て） */
export function taxOnNet(lines: { amount: number; taxRate: number }[]) {
  const m = new Map<number, number>();
  for (const l of lines) m.set(l.taxRate, (m.get(l.taxRate) ?? 0) + l.amount);
  const byRate = [...m].filter(([, a]) => a !== 0).sort((a, b) => b[0] - a[0]).map(([rate, amount]) => ({ rate, amount, tax: Math.floor((amount * rate) / 100) }));
  const net = byRate.reduce((a, r) => a + r.amount, 0), tax = byRate.reduce((a, r) => a + r.tax, 0);
  return { net, tax, total: net + tax, byRate };
}
