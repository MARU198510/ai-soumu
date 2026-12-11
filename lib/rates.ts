/**
 * 公的な料率・税額の計算式（2026年＝令和8年分）。年度が変わったらこのファイルだけを更新する。
 * 出典：
 *  - 協会けんぽ 令和8年3月分からの健康保険料率・介護保険料率（介護 1.62%）
 *  - こども家庭庁 子ども・子育て支援金（協会けんぽ 0.23%、令和8年4月分から）
 *  - 厚生労働省 令和8年度 雇用保険料率（一般の事業 労働者負担 5/1000）
 *  - 国税庁 令和8年分 電子計算機等を使用して源泉徴収税額を計算する方法（財務省告示）
 */
export const KENPO_RATES_2026: Record<string, number> = {
  東京都: 9.85, 神奈川県: 9.92, 埼玉県: 9.67, 愛知県: 9.93, 大阪府: 10.13, 福岡県: 10.11,
};
export const CARE_RATE = 1.62; // 介護保険（40〜64歳）労使合計 %
export const CHILD_SUPPORT_RATE = 0.23; // 子ども・子育て支援金 労使合計 %
export const CHILD_SUPPORT_FROM = "2026-05"; // 4月分保険料＝5月支給の給与から控除（翌月徴収）
export const PENSION_RATE = 18.3; // 厚生年金 労使合計 %
export const EMP_INS: Record<string, { worker: number; employer: number }> = {
  一般: { worker: 5, employer: 8.5 }, // 1000分の
  農林水産清酒: { worker: 6, employer: 9.5 },
  建設: { worker: 6, employer: 10.5 },
};
export const EMP_INS_BEFORE_2026_04: Record<string, { worker: number; employer: number }> = {
  一般: { worker: 5.5, employer: 9 }, 農林水産清酒: { worker: 6.5, employer: 10 }, 建設: { worker: 6.5, employer: 11 },
};
export const COMMUTE_NONTAX_LIMIT = 150000;

/** 健康保険の標準報酬月額表（第1級 58,000円〜第50級 1,390,000円）。[報酬月額の下限, 標準報酬月額] */
export const HEALTH_GRADES: [number, number][] = [
  [0, 58000], [63000, 68000], [73000, 78000], [83000, 88000], [93000, 98000], [101000, 104000], [107000, 110000],
  [114000, 118000], [122000, 126000], [130000, 134000], [138000, 142000], [146000, 150000], [155000, 160000],
  [165000, 170000], [175000, 180000], [185000, 190000], [195000, 200000], [210000, 220000], [230000, 240000],
  [250000, 260000], [270000, 280000], [290000, 300000], [310000, 320000], [330000, 340000], [350000, 360000],
  [370000, 380000], [395000, 410000], [425000, 440000], [455000, 470000], [485000, 500000], [515000, 530000],
  [545000, 560000], [575000, 590000], [605000, 620000], [635000, 650000], [665000, 680000], [695000, 710000],
  [730000, 750000], [770000, 790000], [810000, 830000], [855000, 880000], [905000, 930000], [955000, 980000],
  [1005000, 1030000], [1055000, 1090000], [1115000, 1150000], [1175000, 1210000], [1235000, 1270000],
  [1295000, 1330000], [1355000, 1390000],
];
export const PENSION_MIN = 88000, PENSION_MAX = 650000;

export function healthGrade(monthlyPay: number) {
  let g = 0;
  for (let i = 0; i < HEALTH_GRADES.length; i++) if (monthlyPay >= HEALTH_GRADES[i][0]) g = i;
  return { grade: g + 1, std: HEALTH_GRADES[g][1] };
}
export const pensionStd = (healthStd: number) => Math.min(PENSION_MAX, Math.max(PENSION_MIN, healthStd));

/** 被保険者負担分の端数：50銭以下切り捨て、50銭超切り上げ（給与から控除する場合） */
export function insRound(x: number) {
  const f = Math.floor(x);
  return x - f <= 0.5 ? f : f + 1;
}

/** 令和8年分 月額表の電算機特例（甲欄）。a＝社会保険料等控除後の給与等の金額、n＝扶養親族等の数 */
export function withholdingMonthly2026(a: number, n: number) {
  if (a <= 0) return 0;
  const salaryDed = Math.ceil(
    a <= 158333 ? 54167 : a <= 299999 ? a * 0.3 + 6667 : a <= 549999 ? a * 0.2 + 36667 : a <= 708330 ? a * 0.1 + 91667 : 162500,
  );
  const basic = a <= 2120833 ? 48334 : a <= 2162499 ? 40000 : a <= 2204166 ? 26667 : a <= 2245833 ? 13334 : 0;
  const b = Math.max(0, Math.floor(a - salaryDed - basic - 31667 * n));
  const t =
    b <= 162500 ? b * 0.05105 : b <= 275000 ? b * 0.1021 - 8296 : b <= 579166 ? b * 0.2042 - 36374 : b <= 750000 ? b * 0.23483 - 54113 :
    b <= 1500000 ? b * 0.33693 - 130688 : b <= 3333333 ? b * 0.4084 - 237893 : b * 0.45945 - 408061;
  return Math.max(0, Math.round(t / 10) * 10);
}

/* ───── 年末調整（令和8年分） ───── */

/** 給与所得控除後の金額（令和7年分以降。660万円未満は本来「給与所得控除後の給与等の金額の表」を使う：簡易に算式で計算） */
export function employmentIncome(pay: number) {
  if (pay < 651000) return 0;
  const ded = pay <= 1900000 ? 650000 : pay <= 3600000 ? pay * 0.3 + 80000 : pay <= 6600000 ? pay * 0.2 + 440000 : pay <= 8500000 ? pay * 0.1 + 1100000 : 1950000;
  return Math.max(0, Math.floor(pay - ded));
}
/** 基礎控除（令和7・8年分の特例加算を含む）。income＝合計所得金額 */
export function basicDeduction(income: number) {
  if (income <= 1320000) return 950000;
  if (income <= 3360000) return 880000;
  if (income <= 4890000) return 680000;
  if (income <= 6550000) return 630000;
  if (income <= 23500000) return 580000;
  if (income <= 24000000) return 480000;
  if (income <= 24500000) return 320000;
  if (income <= 25000000) return 160000;
  return 0;
}
/** 年税額（復興特別所得税 102.1% を含み、100円未満切り捨て） */
export function annualTax(taxable: number) {
  const t = Math.floor(taxable / 1000) * 1000;
  const base =
    t <= 1949000 ? t * 0.05 : t <= 3299000 ? t * 0.1 - 97500 : t <= 6949000 ? t * 0.2 - 427500 : t <= 8999000 ? t * 0.23 - 636000 :
    t <= 17999000 ? t * 0.33 - 1536000 : t <= 39999000 ? t * 0.4 - 2796000 : t * 0.45 - 4796000;
  return Math.max(0, Math.floor((Math.max(0, base) * 1.021) / 100) * 100);
}
