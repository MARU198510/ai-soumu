// AIアシスタントが使う「会社データの集計・登録」関数。
// どれも会社ID で必ず絞り込み、他社のデータには触れない。
import { db } from "./db";
import { balances } from "./ledger";
import { isPastDue, lastMonths, monthStart, ymd } from "./format";

const ymRe = /^(\d{4})-(\d{2})$/;
function monthRange(from?: string, to?: string) {
  const months = lastMonths(6);
  const f = from && ymRe.test(from) ? from : months[0].key;
  const t = to && ymRe.test(to) ? to : months[months.length - 1].key;
  const [fy, fm] = f.split("-").map(Number);
  const [ty, tm] = t.split("-").map(Number);
  const out: { key: string; from: Date; to: Date }[] = [];
  let y = fy, m = fm;
  while ((y < ty || (y === ty && m <= tm)) && out.length < 24) {
    const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
    out.push({ key: `${y}-${String(m).padStart(2, "0")}`, from: monthStart(y, m), to: monthStart(ny, nm) });
    y = ny; m = nm;
  }
  return out;
}

/** 月別売上（請求書＋レジ、税抜）と期間内の顧客別上位 */
export async function salesSummary(cid: string, from?: string, to?: string) {
  const months = monthRange(from, to);
  if (!months.length) return { error: "期間の指定が正しくありません（YYYY-MM）" };
  const rows = await Promise.all(
    months.map(async (m) => {
      const [inv, pos] = await Promise.all([
        db.invoice.aggregate({ _sum: { subtotal: true }, _count: true, where: { companyId: cid, status: { in: ["ISSUED", "PARTIAL", "PAID"] }, issueDate: { gte: m.from, lt: m.to } } }),
        db.posSale.aggregate({ _sum: { subtotal: true }, _count: true, where: { companyId: cid, voided: false, soldAt: { gte: m.from, lt: m.to } } }),
      ]);
      const invoice = inv._sum.subtotal ?? 0, register = pos._sum.subtotal ?? 0;
      return { month: m.key, invoiceSales: invoice, registerSales: register, total: invoice + register, invoices: inv._count, registerReceipts: pos._count };
    }),
  );
  const byCustomer = await db.invoice.groupBy({
    by: ["customerId"], _sum: { subtotal: true },
    where: { companyId: cid, status: { in: ["ISSUED", "PARTIAL", "PAID"] }, issueDate: { gte: months[0].from, lt: months[months.length - 1].to } },
    orderBy: { _sum: { subtotal: "desc" } }, take: 5,
  });
  const names = new Map((await db.customer.findMany({ where: { id: { in: byCustomer.map((b) => b.customerId) } } })).map((c) => [c.id, c.name]));
  return {
    note: "金額は円・税抜",
    months: rows,
    periodTotal: rows.reduce((a, r) => a + r.total, 0),
    topCustomers: byCustomer.map((b) => ({ customer: names.get(b.customerId) ?? "?", sales: b._sum.subtotal ?? 0 })),
  };
}

/** 未入金の請求書 */
export async function unpaidInvoices(cid: string) {
  const now = new Date();
  const list = await db.invoice.findMany({
    where: { companyId: cid, status: { in: ["ISSUED", "PARTIAL"] } }, include: { customer: true }, orderBy: { dueDate: "asc" },
  });
  return {
    count: list.length,
    totalUnpaid: list.reduce((a, i) => a + i.total - i.paid, 0),
    invoices: list.map((i) => ({
      number: i.number, customer: i.customer.name, issueDate: ymd(i.issueDate), dueDate: ymd(i.dueDate),
      total: i.total, paid: i.paid, unpaid: i.total - i.paid, overdue: isPastDue(i.dueDate, now),
    })),
  };
}

/** 顧客の検索（名前・担当者・業種）と取引状況 */
export async function searchCustomers(cid: string, query: string) {
  const q = query.trim();
  const list = await db.customer.findMany({
    where: { companyId: cid, ...(q ? { OR: [{ name: { contains: q } }, { contact: { contains: q } }, { industry: { contains: q } }] } : {}) },
    include: { invoices: { where: { status: { in: ["ISSUED", "PARTIAL", "PAID"] } } }, notes: { orderBy: { createdAt: "desc" }, take: 2 } },
    take: 10, orderBy: { name: "asc" },
  });
  return list.map((c) => ({
    name: c.name, contact: c.contact, email: c.email, phone: c.phone, industry: c.industry,
    totalBilled: c.invoices.reduce((a, i) => a + i.total, 0),
    unpaid: c.invoices.reduce((a, i) => a + i.total - i.paid, 0),
    lastInvoice: c.invoices.length ? ymd(c.invoices.reduce((a, i) => (i.issueDate > a ? i.issueDate : a), c.invoices[0].issueDate)) : null,
    recentNotes: c.notes.map((n) => `${ymd(n.createdAt)} ${n.kind}: ${n.body}`),
  }));
}

/** 在庫の状況（倉庫別） */
export async function stockStatus(cid: string, onlyLow: boolean) {
  const products = await db.product.findMany({
    where: { companyId: cid }, include: { levels: { include: { warehouse: true } }, supplier: true }, orderBy: { code: "asc" },
  });
  return products
    .filter((p) => !onlyLow || p.stock <= p.reorderAt)
    .map((p) => ({
      code: p.code, name: p.name, totalStock: p.stock, reorderAt: p.reorderAt, low: p.stock <= p.reorderAt,
      unitPrice: p.unitPrice, unitCost: p.unitCost, taxRatePercent: p.taxRate, supplier: p.supplier?.name ?? null,
      byWarehouse: p.levels.map((l) => ({ warehouse: l.warehouse.name, qty: l.qty })),
    }));
}

/** 給与の集計（確定済みの月） */
export async function payrollSummary(cid: string, yearMonth?: string) {
  const run = await db.payrollRun.findFirst({
    where: { companyId: cid, ...(yearMonth ? { yearMonth } : {}) }, orderBy: { yearMonth: "desc" },
    include: { payslips: { include: { employee: true } } },
  });
  if (!run) return { error: yearMonth ? `${yearMonth} の給与は確定されていません` : "確定済みの給与がありません" };
  const sum = (k: "gross" | "deductions" | "net" | "healthIns" | "pension" | "incomeTax" | "overtimePay") => run.payslips.reduce((a, p) => a + p[k], 0);
  return {
    yearMonth: run.yearMonth, employees: run.payslips.length,
    totalGross: sum("gross"), totalDeductions: sum("deductions"), totalNet: sum("net"),
    totalOvertimePay: sum("overtimePay"), totalHealthIns: sum("healthIns"), totalPension: sum("pension"), totalIncomeTax: sum("incomeTax"),
    perEmployee: run.payslips.map((p) => ({ name: p.employee.name, gross: p.gross, net: p.net, overtimeHours: Math.round((p.overtimeMin / 60) * 10) / 10 })),
  };
}

/** 損益（期間の売上・費用・利益） */
export async function profitLoss(cid: string, from?: string, to?: string) {
  const months = monthRange(from, to);
  if (!months.length) return { error: "期間の指定が正しくありません（YYYY-MM）" };
  const b = await balances(cid, months[months.length - 1].to, months[0].from);
  const rev = b.filter((x) => x.type === "REVENUE" && x.balance !== 0);
  const exp = b.filter((x) => x.type === "EXPENSE" && x.balance !== 0);
  const r = rev.reduce((a, x) => a + x.balance, 0), e = exp.reduce((a, x) => a + x.balance, 0);
  return {
    period: `${months[0].key}〜${months[months.length - 1].key}`,
    revenue: rev.map((x) => ({ account: x.name, amount: x.balance })),
    expenses: exp.map((x) => ({ account: x.name, amount: x.balance })),
    totalRevenue: r, totalExpenses: e, profit: r - e,
  };
}

/** 顧客の登録（同じ名前があれば登録しない） */
export async function createCustomer(
  cid: string,
  d: { name: string; contact?: string | null; email?: string | null; phone?: string | null; address?: string | null; industry?: string | null; memo?: string | null },
) {
  const name = d.name.trim();
  if (!name) return { error: "会社名が空です" };
  const dup = await db.customer.findFirst({ where: { companyId: cid, name } });
  if (dup) return { error: `「${name}」はすでに登録されています`, customerId: dup.id };
  const clean = (v?: string | null) => (v && v.trim() ? v.trim() : null);
  const c = await db.customer.create({
    data: { companyId: cid, name, contact: clean(d.contact), email: clean(d.email), phone: clean(d.phone), address: clean(d.address), industry: clean(d.industry), memo: clean(d.memo) },
  });
  return { ok: true, customerId: c.id, name: c.name, url: `/customers/${c.id}` };
}

/** 顧客への対応履歴の追加 */
export async function addCustomerNote(cid: string, customerName: string, kind: string, body: string, author: string) {
  const list = await db.customer.findMany({ where: { companyId: cid, name: { contains: customerName.trim() } }, take: 3 });
  if (list.length === 0) return { error: `「${customerName}」という顧客は見つかりません` };
  if (list.length > 1) return { error: "複数の顧客が当てはまります。正確な会社名を指定してください", candidates: list.map((c) => c.name) };
  if (!body.trim()) return { error: "内容が空です" };
  await db.customerNote.create({ data: { customerId: list[0].id, kind: kind || "メモ", body: body.trim(), author } });
  return { ok: true, customer: list[0].name, url: `/customers/${list[0].id}` };
}

/** 経費として使える勘定科目（請求書の読み取りで使う） */
export const EXPENSE_ACCOUNTS = [
  { code: "141", name: "商品（仕入）" },
  { code: "621", name: "地代家賃" },
  { code: "631", name: "水道光熱費" },
  { code: "641", name: "通信費" },
  { code: "651", name: "消耗品費" },
  { code: "699", name: "雑費" },
] as const;
