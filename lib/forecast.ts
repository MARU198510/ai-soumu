// 売上予測・資金繰り予測の計算（データベースに触れない純粋な関数。テストしやすくするため分けている）

export type ForecastPoint = { value: number; low: number; high: number };
export type SalesForecast = {
  method: "季節性あり" | "傾向" | "平均" | "データ不足";
  points: ForecastPoint[];
  /** 1か月あたりの傾き（円）。季節性ありの場合は季節を除いた傾き */
  trend: number;
  /** 月ごとの季節係数（1月〜12月、1.0 が平均）。季節性ありの場合だけ */
  seasonal?: number[];
};

const Z80 = 1.2816; // 80% の予測区間

/**
 * 月別売上から先の月を予測する。
 * - 24か月以上: 季節係数（月ごとのクセ）を外してから傾向を当てはめ、戻す
 * - 4〜23か月: 減衰つきの傾向（Holt 法）。データが少ないので傾きは先ほど弱める
 * - 1〜3か月: 平均
 * history は古い順の完了した月。startMonth は history[0] の月（1〜12）。
 */
export function forecastSales(history: number[], horizon: number, startMonth = 1): SalesForecast {
  const n = history.length;
  if (n === 0) return { method: "データ不足", trend: 0, points: Array.from({ length: horizon }, () => ({ value: 0, low: 0, high: 0 })) };
  if (n < 4) {
    const mean = history.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(history.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : mean * 0.3;
    return { method: "平均", trend: 0, points: Array.from({ length: horizon }, () => band(mean, sd * Z80)) };
  }

  let seasonal: number[] | undefined;
  let series = history;
  if (n >= 24) {
    seasonal = seasonalIndex(history, startMonth);
    series = history.map((v, i) => v / seasonal![(startMonth - 1 + i) % 12]);
  }
  const phi = 0.9; // 傾きの減衰
  const { level, slope, errors } = holt(series, 0.5, 0.3, phi);
  const sd = Math.sqrt(errors.reduce((a, e) => a + e * e, 0) / Math.max(1, errors.length));
  const points: ForecastPoint[] = [];
  let damp = 0;
  for (let h = 1; h <= horizon; h++) {
    damp += phi ** h;
    let v = level + damp * slope;
    const s = seasonal ? seasonal[(startMonth - 1 + n + h - 1) % 12] : 1;
    v *= s;
    points.push(band(v, Z80 * sd * s * Math.sqrt(h)));
  }
  return { method: seasonal ? "季節性あり" : "傾向", trend: Math.round(slope), points, ...(seasonal ? { seasonal } : {}) };
}

function band(v: number, w: number): ForecastPoint {
  const value = Math.max(0, Math.round(v));
  return { value, low: Math.max(0, Math.round(v - w)), high: Math.max(0, Math.round(v + w)) };
}

/** 減衰つき Holt 法。1期先の予測誤差も返す */
export function holt(xs: number[], alpha: number, beta: number, phi: number) {
  let level = xs[0];
  let slope = xs.length > 1 ? xs[1] - xs[0] : 0;
  const errors: number[] = [];
  for (let i = 1; i < xs.length; i++) {
    const pred = level + phi * slope;
    errors.push(xs[i] - pred);
    const prev = level;
    level = alpha * xs[i] + (1 - alpha) * pred;
    slope = beta * (level - prev) + (1 - beta) * phi * slope;
  }
  return { level, slope, errors };
}

/** 月ごとの季節係数（12個、平均1.0）。12か月移動平均との比を月ごとに平均する */
export function seasonalIndex(xs: number[], startMonth = 1): number[] {
  const sums = Array(12).fill(0), cnt = Array(12).fill(0);
  for (let i = 6; i < xs.length - 6; i++) {
    // 中心化した12か月移動平均
    let ma = 0;
    for (let k = -6; k <= 6; k++) ma += xs[i + k] * (Math.abs(k) === 6 ? 0.5 : 1);
    ma /= 12;
    if (ma <= 0) continue;
    const m = (startMonth - 1 + i) % 12;
    sums[m] += xs[i] / ma;
    cnt[m]++;
  }
  const raw = sums.map((s, m) => (cnt[m] ? s / cnt[m] : 1));
  const avg = raw.reduce((a, b) => a + b, 0) / 12;
  return raw.map((r) => Math.round((r / avg) * 1000) / 1000);
}

/* ───────── 資金繰り ───────── */

export type CashRow = {
  key: string; // YYYY-MM
  label: string;
  opening: number;
  inflows: { receivables: number; pipeline: number; forecastSales: number; other: number };
  outflows: { payables: number; purchases: number; payroll: number; bonus: number; fixed: number; other: number };
  totalIn: number;
  totalOut: number;
  closing: number;
};

export type CashInput = {
  months: { key: string; label: string }[]; // 0番目は今月（今日以降の残り）
  openingCash: number;
  /** 月ごとにすでに決まっている入金・出金（売掛金・受注・買掛金・発注など） */
  receivables: number[];
  pipeline: number[];
  payables: number[];
  bonus: number[];
  /** 予測売上（税抜）。0番目は今月の残り分 */
  salesForecast: number[];
  /** 予測売上のうちレジ（当月入金）の割合 0〜1 */
  posShare: number;
  /** 請求書売上の入金までの月数（0〜3） */
  collectLagMonths: number;
  /** 売上原価率 0〜1。予測売上に対する仕入として、翌月に支払う */
  costRatio: number;
  /** 発注済みで予測仕入から差し引く額（月ごと） */
  scheduledPurchases: number[];
  payroll: number[]; // 月ごとの給与・社会保険の支払い
  fixedMonthly: number; // 家賃・光熱費などの月額
  fixedFirstMonth?: number; // 今月の残り日数分の固定費
  otherIn: number[];
  otherOut: number[];
  taxRate?: number;
};

/** 月ごとの資金繰り表を作る */
export function cashPlan(c: CashInput): CashRow[] {
  const tr = 1 + (c.taxRate ?? 10) / 100;
  const n = c.months.length;
  const at = (a: number[], i: number) => a[i] ?? 0;
  // 予測売上の入金：レジ分は当月、請求書分は lag か月後
  const salesIn = Array(n).fill(0);
  const purchaseOut = Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const s = at(c.salesForecast, i) * tr;
    salesIn[i] += s * c.posShare;
    if (i + c.collectLagMonths < n) salesIn[i + c.collectLagMonths] += s * (1 - c.posShare);
    // 予測売上に必要な仕入は翌月払い（発注済みの分は差し引く）
    if (i + 1 < n) purchaseOut[i + 1] += at(c.salesForecast, i) * c.costRatio * tr;
  }
  for (let i = 0; i < n; i++) purchaseOut[i] = Math.max(0, purchaseOut[i] - at(c.scheduledPurchases, i));

  const rows: CashRow[] = [];
  let bal = c.openingCash;
  for (let i = 0; i < n; i++) {
    const inflows = { receivables: at(c.receivables, i), pipeline: at(c.pipeline, i), forecastSales: Math.round(salesIn[i]), other: at(c.otherIn, i) };
    const outflows = {
      payables: at(c.payables, i), purchases: Math.round(purchaseOut[i]), payroll: at(c.payroll, i), bonus: at(c.bonus, i),
      fixed: i === 0 ? (c.fixedFirstMonth ?? 0) : c.fixedMonthly, other: at(c.otherOut, i),
    };
    const totalIn = Object.values(inflows).reduce((a, b) => a + b, 0);
    const totalOut = Object.values(outflows).reduce((a, b) => a + b, 0);
    const opening = bal;
    bal = opening + totalIn - totalOut;
    rows.push({ ...c.months[i], opening, inflows, outflows, totalIn, totalOut, closing: bal });
  }
  return rows;
}

/** 資金繰りの注意点 */
export function cashAlerts(rows: CashRow[], safety: number) {
  const min = rows.reduce((a, r) => (r.closing < a.closing ? r : a), rows[0]);
  const short = rows.find((r) => r.closing < 0);
  const thin = rows.find((r) => r.closing < safety);
  return {
    min: min ? { label: min.label, closing: min.closing } : null,
    shortage: short ? { label: short.label, closing: short.closing } : null,
    belowSafety: thin && !short ? { label: thin.label, closing: thin.closing } : null,
  };
}

/** 日付の差（日数）の平均。データがなければ fallback */
export function avgDays(pairs: { from: Date; to: Date }[], fallback: number) {
  if (!pairs.length) return fallback;
  const d = pairs.reduce((a, p) => a + (p.to.getTime() - p.from.getTime()) / 86400000, 0) / pairs.length;
  return Math.max(0, Math.round(d));
}
