// 売上予測・資金繰り予測のためのデータ集め（会社IDで必ず絞り込む）
import { db } from "./db";
import { ACC } from "./accounts";
import { taxOnNet } from "./tax";
import { addDays, calcTotals, isPastDue, jstParts, lastMonths, monthStart } from "./format";
import { bankBalance } from "./bank/ops";
import { avgDays, cashAlerts, cashPlan, forecastSales, type CashRow, type SalesForecast } from "./forecast";

export const HORIZON = 6; // 今月＋5か月
const HISTORY = 24;
const FIXED_CODES = ["621", "631", "641", "651", "699"];

export type Scenario = {
  salesPct: number; // 売上の増減（%）
  delayDays: number; // 入金の遅れ（日）
  extraIn: number; extraInMonth: number; // 借入・臨時の入金
  extraOut: number; extraOutMonth: number; // 設備投資など臨時の支出
  fixed: number | null; // 固定費の月額（null なら実績の平均）
};
export const DEFAULT_SCENARIO: Scenario = { salesPct: 0, delayDays: 0, extraIn: 0, extraInMonth: 1, extraOut: 0, extraOutMonth: 1, fixed: null };

const clampInt = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
/** 画面のフォーム（URLの値）から条件を読む。範囲外は丸める */
export function parseScenario(q: Record<string, string | undefined>): Scenario {
  const has = (k: string) => q[k] !== undefined && q[k] !== "";
  return {
    salesPct: has("sales") ? clampInt(q.sales, -90, 200, 0) : 0,
    delayDays: has("delay") ? clampInt(q.delay, 0, 180, 0) : 0,
    extraIn: has("in") ? clampInt(q.in, 0, 10_000_000_000, 0) : 0,
    extraInMonth: has("inm") ? clampInt(q.inm, 0, HORIZON - 1, 1) : 1,
    extraOut: has("out") ? clampInt(q.out, 0, 10_000_000_000, 0) : 0,
    extraOutMonth: has("outm") ? clampInt(q.outm, 0, HORIZON - 1, 1) : 1,
    fixed: has("fixed") ? clampInt(q.fixed, 0, 10_000_000_000, 0) : null,
  };
}
export const isDefaultScenario = (s: Scenario) => JSON.stringify(s) === JSON.stringify(DEFAULT_SCENARIO);

export type Forecast = Awaited<ReturnType<typeof buildForecast>>;

export async function buildForecast(cid: string, sc: Scenario = DEFAULT_SCENARIO, now = new Date(), basis: "bank" | "book" = "bank") {
  const p = jstParts(now);
  const thisMonth = monthStart(p.y, p.m);
  const past = lastMonths(HISTORY + 1, now).slice(0, HISTORY); // 完了した月（古い順）
  // 今月から HORIZON か月
  const months = Array.from({ length: HORIZON }, (_, i) => {
    let y = p.y, m = p.m + i;
    while (m > 12) { m -= 12; y++; }
    const y2 = m === 12 ? y + 1 : y, m2 = m === 12 ? 1 : m + 1;
    return { key: `${y}-${String(m).padStart(2, "0")}`, label: i === 0 ? `${m}月（今月）` : `${m}月`, month: m, year: y, from: monthStart(y, m), to: monthStart(y2, m2) };
  });
  const end = months[HORIZON - 1].to;
  /** 日付がどの月に入るか（今月より前＝期限切れは今月に入れる。範囲外は -1） */
  const bucket = (d: Date) => {
    if (d < months[0].to) return 0;
    const i = months.findIndex((m) => d >= m.from && d < m.to);
    return i;
  };
  const zeros = () => Array(HORIZON).fill(0) as number[];

  const histFrom = past[0].from;
  const [company, invs, poss, openInv, drafts, received, pos, runs, bonusRuns, cashLines, plLines] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: cid }, select: { payDay: true } }),
    db.invoice.findMany({ where: { companyId: cid, status: { in: ["ISSUED", "PARTIAL", "PAID"] }, issueDate: { gte: histFrom } }, select: { issueDate: true, dueDate: true, subtotal: true, total: true, status: true, payments: { select: { paidOn: true } } } }),
    db.posSale.findMany({ where: { companyId: cid, voided: false, soldAt: { gte: histFrom } }, select: { soldAt: true, subtotal: true } }),
    db.invoice.findMany({ where: { companyId: cid, status: { in: ["ISSUED", "PARTIAL"] } }, select: { dueDate: true, total: true, paid: true } }),
    db.invoice.findMany({ where: { companyId: cid, status: "DRAFT" }, select: { subtotal: true, total: true } }),
    db.order.findMany({ where: { companyId: cid, status: "RECEIVED" }, select: { lines: { select: { qty: true, unitPrice: true, taxRate: true } } } }),
    db.purchaseOrder.findMany({ where: { companyId: cid, status: { in: ["ORDERED", "PARTIAL", "RECEIVED"] } }, include: { lines: true, supplier: { select: { leadDays: true } } } }),
    db.payrollRun.findMany({ where: { companyId: cid }, orderBy: { yearMonth: "desc" }, take: 3, include: { payslips: { select: { gross: true } } } }),
    db.bonusRun.findMany({ where: { companyId: cid, paidOn: { gte: addDays(thisMonth, -366) } }, include: { slips: { select: { amount: true } } } }),
    db.journalLine.aggregate({ _sum: { debit: true, credit: true }, where: { entry: { companyId: cid }, account: { code: ACC.cash } } }),
    db.journalLine.findMany({
      where: { entry: { companyId: cid, date: { gte: past[HISTORY - 6].from, lt: thisMonth } }, account: { code: { in: [ACC.sales, ACC.cogs, "612", ...FIXED_CODES] } } },
      select: { debit: true, credit: true, account: { select: { code: true } }, entry: { select: { date: true, source: true, sourceRef: true } } },
    }),
  ]);

  /* ── 売上の実績（請求書＋レジ、税抜） ── */
  const keyOf = (d: Date) => { const j = jstParts(d); return `${j.y}-${String(j.m).padStart(2, "0")}`; };
  const byMonth = new Map<string, { inv: number; pos: number }>();
  const add = (k: string, f: "inv" | "pos", v: number) => { const o = byMonth.get(k) ?? { inv: 0, pos: 0 }; o[f] += v; byMonth.set(k, o); };
  for (const i of invs) add(keyOf(i.issueDate), "inv", i.subtotal);
  for (const s of poss) add(keyOf(s.soldAt), "pos", s.subtotal);
  const history = past.map((m) => ({ key: m.key, label: m.label, year: Number(m.key.slice(0, 4)), ...(byMonth.get(m.key) ?? { inv: 0, pos: 0 }) })).map((h) => ({ ...h, total: h.inv + h.pos }));
  // 売上が始まる前の月は予測に使わない
  const first = history.findIndex((h) => h.total > 0);
  const used = first < 0 ? [] : history.slice(first);
  const cur = byMonth.get(months[0].key) ?? { inv: 0, pos: 0 };
  const actualThisMonth = cur.inv + cur.pos;
  const startMonth = used.length ? Number(used[0].key.slice(5)) : p.m;
  const fc: SalesForecast = forecastSales(used.map((h) => h.total), HORIZON, startMonth);
  const k = 1 + sc.salesPct / 100;
  const salesRows = months.map((m, i) => {
    const base = fc.points[i];
    const value = i === 0 ? Math.max(base.value, actualThisMonth) : base.value;
    return { key: m.key, label: m.label, value: Math.round(value * k), low: Math.round(Math.max(base.low, i === 0 ? actualThisMonth : 0) * k), high: Math.round(Math.max(base.high, i === 0 ? actualThisMonth : 0) * k), baseValue: value };
  });

  /* ── 前提（実績から） ── */
  const recent = used.slice(-3);
  const recentTotal = recent.reduce((a, h) => a + h.total, 0);
  const posShare = recentTotal ? recent.reduce((a, h) => a + h.pos, 0) / recentTotal : 0;
  const paidPairs = invs.filter((i) => i.status === "PAID" && i.payments.length).map((i) => ({ from: i.issueDate, to: i.payments.reduce((a, x) => (x.paidOn > a ? x.paidOn : a), i.payments[0].paidOn) }));
  const collectDays = avgDays(paidPairs, 30);
  const termDays = avgDays(invs.map((i) => ({ from: i.issueDate, to: i.dueDate })), 30);
  const lag = Math.min(4, Math.max(0, Math.round((collectDays + sc.delayDays) / 30)));
  const sum = (code: string, f: "debit" | "credit", from?: Date) => plLines.filter((l) => l.account.code === code && (!from || l.entry.date >= from)).reduce((a, l) => a + l[f], 0);
  const salesBook = sum(ACC.sales, "credit"), cogsBook = sum(ACC.cogs, "debit");
  const costRatio = salesBook > 0 ? Math.min(1.5, cogsBook / salesBook) : 0.6;
  const fixedFrom = past[HISTORY - 3].from;
  const fixedActual = Math.round(FIXED_CODES.reduce((a, c) => a + sum(c, "debit", fixedFrom), 0) / 3);
  const fixedMonthly = sc.fixed ?? fixedActual;

  /* ── 決まっている入金 ── */
  const receivables = zeros();
  let overdue = 0;
  for (const i of openInv) {
    const due = addDays(i.dueDate, sc.delayDays);
    const left = i.total - i.paid;
    if (isPastDue(i.dueDate, now)) overdue += left;
    const b = bucket(due);
    if (b >= 0) receivables[b] += left;
  }
  // オンラインで支払い済みで、決済会社からの振込を待っているお金（数日で入金される）
  const gw = await db.journalLine.aggregate({ _sum: { debit: true, credit: true }, where: { entry: { companyId: cid }, account: { code: ACC.gateway } } });
  receivables[0] += Math.max(0, (gw._sum.debit ?? 0) - (gw._sum.credit ?? 0));
  const pipeline = zeros();
  let pipelineSubtotal = 0;
  const pipeAt = bucket(addDays(now, termDays + sc.delayDays));
  for (const d of drafts) { pipelineSubtotal += d.subtotal; if (pipeAt >= 0) pipeline[pipeAt] += d.total; }
  for (const o of received) {
    const t = calcTotals(o.lines);
    pipelineSubtotal += t.subtotal;
    if (pipeAt >= 0) pipeline[pipeAt] += t.total;
  }

  /* ── 決まっている出金 ── */
  const payables = zeros(), scheduled = zeros();
  for (const po of pos) {
    const lead = po.supplier.leadDays;
    const arrive = po.expectedDate ?? addDays(po.orderDate, lead);
    const unpaidReceived = po.receivedAmount - po.paidAmount;
    if (unpaidReceived > 0) { const b = bucket(addDays(arrive, 30)); if (b >= 0) payables[b] += unpaidReceived; }
    const notYet = taxOnNet(po.lines.map((l) => ({ amount: Math.max(0, l.qty - l.receivedQty) * l.unitCost, taxRate: l.taxRate }))).total;
    if (notYet > 0 && po.status !== "RECEIVED") {
      const b = bucket(addDays(arrive, 30));
      if (b >= 0) { payables[b] += notYet; scheduled[b] += notYet; }
    }
  }

  // 給与：直近（最大3回）の総支給＋会社負担の平均。今月分が確定済みなら今月は支払い済み
  const runIds = new Set(runs.map((r) => r.id));
  const employerShare = plLines.filter((l) => l.account.code === "612" && l.entry.source === "給与" && l.entry.sourceRef && runIds.has(l.entry.sourceRef)).reduce((a, l) => a + l.debit, 0);
  let payrollMonthly = 0, payrollBasis = "";
  if (runs.length) {
    const gross = runs.reduce((a, r) => a + r.payslips.reduce((b, s) => b + s.gross, 0), 0);
    payrollMonthly = Math.round((gross + employerShare) / runs.length);
    payrollBasis = `直近${runs.length}か月の確定給与の平均（総支給＋会社負担の社会保険料）`;
  } else {
    const emps = await db.employee.findMany({ where: { companyId: cid, active: true }, select: { baseSalary: true, commute: true, positionAllowance: true, housingAllowance: true, familyAllowance: true, fixedOvertimePay: true } });
    payrollMonthly = Math.round(emps.reduce((a, e) => a + e.baseSalary + e.commute + e.positionAllowance + e.housingAllowance + e.familyAllowance + e.fixedOvertimePay, 0) * 1.15);
    payrollBasis = "従業員の基本給・手当の合計 × 1.15（会社負担の社会保険料の目安）";
  }
  const paidThisMonth = runs.some((r) => r.yearMonth === months[0].key);
  const payroll = months.map((_, i) => (i === 0 && (paidThisMonth || p.d > company.payDay) ? 0 : payrollMonthly));

  // 賞与：前年の同じ月に支給があれば同額（会社負担15%を上乗せ）を見込む
  const bonus = zeros();
  for (const b of bonusRuns) {
    const bm = jstParts(b.paidOn);
    const amount = Math.round(b.slips.reduce((a, s) => a + s.amount, 0) * 1.15);
    const i = months.findIndex((m) => m.month === bm.m && !(m.year === bm.y));
    if (i >= 0 && !(i === 0 && bm.y === p.y)) bonus[i] += amount;
  }

  /* ── 予測売上のうち、まだ決まっていない分 ── */
  const salesForecast = salesRows.map((r, i) => (i === 0 ? Math.max(0, r.value - actualThisMonth - pipelineSubtotal) : r.value));

  const otherIn = zeros(), otherOut = zeros();
  if (sc.extraIn) otherIn[sc.extraInMonth] += sc.extraIn;
  if (sc.extraOut) otherOut[sc.extraOutMonth] += sc.extraOut;
  const bookCash = (cashLines._sum.debit ?? 0) - (cashLines._sum.credit ?? 0);
  // 銀行口座の残高がわかれば、それを今の資金とする（帳簿に未処理の入出金があっても実際の残高から予測できる）
  const bank = await bankBalance(cid);
  const useBank = !!bank && basis === "bank";
  const openingCash = useBank ? bank.total : bookCash;

  const rows: CashRow[] = cashPlan({
    months, openingCash, receivables, pipeline, payables, bonus, salesForecast, posShare, collectLagMonths: lag,
    costRatio, scheduledPurchases: scheduled, payroll, fixedMonthly, otherIn, otherOut,
    fixedFirstMonth: Math.round((fixedMonthly * (months[0].to.getTime() - now.getTime())) / (months[0].to.getTime() - months[0].from.getTime())),
  });
  const later = rows.slice(1);
  const safety = later.length ? Math.round(later.reduce((a, r) => a + r.totalOut, 0) / later.length) : 0;
  const alerts = cashAlerts(rows, safety);

  return {
    asOf: now,
    months: months.map(({ key, label }) => ({ key, label })),
    history: history.slice(-12).map((h) => ({ key: h.key, label: h.label, total: h.total, invoice: h.inv, register: h.pos })),
    actualThisMonth,
    sales: { method: fc.method, trend: fc.trend, monthsUsed: used.length, rows: salesRows },
    cash: { openingCash, bookCash, bank, basis: useBank ? ("bank" as const) : ("book" as const), rows, safety, alerts, end },
    assumptions: {
      collectDays, termDays, lagMonths: lag, posShare: Math.round(posShare * 1000) / 10, costRatio: Math.round(costRatio * 1000) / 10,
      payrollMonthly, payrollBasis, payDay: company.payDay, fixedMonthly, fixedActual, overdue, pipelineSubtotal,
    },
    scenario: sc,
  };
}

/** AIに渡す要約（数字はすべて円） */
export function forecastBrief(f: Forecast) {
  return {
    note: "金額は円。売上は税抜、資金（入金・出金・残高）は税込の現金ベース。予測は過去の実績からの機械的な推計で、確実なものではありません。",
    today: f.asOf.toISOString().slice(0, 10),
    salesHistoryLast12Months: f.history.map((h) => ({ month: h.key, sales: h.total })),
    salesForecast: { method: f.sales.method, monthsOfDataUsed: f.sales.monthsUsed, months: f.sales.rows.map((r) => ({ month: r.key, forecast: r.value, low80: r.low, high80: r.high })) },
    cashNow: f.cash.openingCash,
    cashNowBasis: f.cash.basis === "bank" ? `銀行口座の残高の合計${f.cash.bank?.pendingCount ? `（帳簿に未処理の銀行明細が${f.cash.bank.pendingCount}件あり）` : ""}` : "会計帳簿の現金預金の残高",
    cashPlan: f.cash.rows.map((r) => ({ month: r.key, cashIn: r.totalIn, cashOut: r.totalOut, endBalance: r.closing, in: r.inflows, out: r.outflows })),
    safetyLine: f.cash.safety,
    alerts: f.cash.alerts,
    assumptions: f.assumptions,
    scenario: f.scenario,
  };
}
