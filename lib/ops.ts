import { db, lockRow, type Tx } from "./db";
import { ACC, postJournal } from "./accounts";
import { addDays, calcTotals, isPastDue, ym } from "./format";
import { taxOnNet } from "./tax";
import { calcMonthly, employedIn, summarize } from "./payroll";
import { EMP_INS, EMP_INS_BEFORE_2026_04 } from "./rates";

const employerEmpIns = (ym: string, kind: string, wage: number) => Math.floor((wage * ((ym >= "2026-04" ? EMP_INS : EMP_INS_BEFORE_2026_04)[kind] ?? EMP_INS["一般"]).employer) / 1000);

import { MAX_YEN, OpError } from "./errors";
import { adjustStock, defaultWarehouse, movingAverage } from "./stock";
export { OpError };

async function nextNumber(tx: Tx, companyId: string, kind: "order" | "invoice") {
  const c = await tx.company.update({
    where: { id: companyId },
    data: kind === "order" ? { orderSeq: { increment: 1 } } : { invoiceSeq: { increment: 1 } },
  });
  const seq = kind === "order" ? c.orderSeq : c.invoiceSeq;
  return (kind === "order" ? c.orderPrefix : c.invoicePrefix) + String(seq).padStart(5, "0");
}

export async function createOrder(companyId: string, customerId: string, date: Date, lines: { productId: string; qty: number }[]) {
  return db.$transaction(async (tx) => {
    const products = await tx.product.findMany({ where: { companyId, id: { in: lines.map((l) => l.productId) } } });
    if (!lines.length) throw new OpError("明細を1行以上入力してください");
    const total = calcTotals(lines.map((l) => { const p = products.find((x) => x.id === l.productId); return { qty: l.qty || 0, unitPrice: p?.unitPrice ?? 0, taxRate: p?.taxRate ?? 10 }; })).total;
    if (total > MAX_YEN) throw new OpError("金額が大きすぎます。数量を確認してください");
    const number = await nextNumber(tx, companyId, "order");
    return tx.order.create({
      data: {
        companyId, customerId, number, orderDate: date,
        lines: {
          create: lines.map((l) => {
            const p = products.find((x) => x.id === l.productId);
            if (!p) throw new OpError("商品が見つかりません");
            if (!(l.qty > 0)) throw new OpError("数量は1以上にしてください");
            return { productId: p.id, description: p.name, qty: l.qty, unitPrice: p.unitPrice, taxRate: p.taxRate };
          }),
        },
      },
    });
  });
}

/** 受注確定 → 在庫引当・出庫 → 請求書ドラフト作成 */
export async function confirmOrder(companyId: string, orderId: string, now = new Date()) {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "Order", orderId);
    const o = await tx.order.findFirst({ where: { id: orderId, companyId }, include: { lines: true } });
    if (!o) throw new OpError("受注が見つかりません");
    if (o.status !== "RECEIVED") throw new OpError("この受注はすでに処理済みです");
    const costs = new Map<string, number>();
    const wh = await defaultWarehouse(tx, companyId);
    for (const l of o.lines) {
      if (!l.productId) continue;
      const p = await tx.product.findUnique({ where: { id: l.productId } });
      if (!p) continue;
      await adjustStock(tx, { productId: p.id, warehouseId: wh.id, delta: -l.qty, kind: "出庫", memo: `受注 ${o.number}`, at: now });
      costs.set(p.id, p.unitCost);
    }
    await tx.order.update({ where: { id: o.id }, data: { status: "CONFIRMED" } });
    const t = calcTotals(o.lines);
    const number = await nextNumber(tx, companyId, "invoice");
    return tx.invoice.create({
      data: {
        companyId, number, customerId: o.customerId, orderId: o.id, issueDate: now, dueDate: addDays(now, 30),
        subtotal: t.subtotal, tax: t.tax, total: t.total,
        lines: { create: o.lines.map((l) => ({ productId: l.productId, description: l.description, qty: l.qty, unitPrice: l.unitPrice, taxRate: l.taxRate, unitCost: l.productId ? costs.get(l.productId) ?? 0 : 0 })) },
      },
    });
  });
}

/** 請求書発行 → 売掛金/売上・仮受消費税、売上原価/商品 の仕訳 */
export async function issueInvoice(companyId: string, invoiceId: string, date?: Date) {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "Invoice", invoiceId);
    const inv = await tx.invoice.findFirst({ where: { id: invoiceId, companyId }, include: { lines: true } });
    if (!inv) throw new OpError("請求書が見つかりません");
    if (inv.status !== "DRAFT") throw new OpError("下書きの請求書だけ発行できます");
    const d = date ?? inv.issueDate;
    const cost = inv.lines.reduce((a, l) => a + l.unitCost * l.qty, 0);
    const customer = await tx.customer.findUniqueOrThrow({ where: { id: inv.customerId }, select: { name: true } });
    await postJournal(tx, companyId, {
      date: d, memo: `${inv.number} 売上計上（${customer.name}）`, source: "請求書", sourceRef: inv.id,
      lines: [
        { code: ACC.ar, debit: inv.total },
        ...calcTotals(inv.lines).byRate.flatMap((r) => [
          { code: ACC.sales, credit: r.amount, taxRate: r.rate },
          { code: ACC.taxReceived, credit: r.tax, taxRate: r.rate },
        ]),
      ],
    });
    if (cost > 0)
      await postJournal(tx, companyId, {
        date: d, memo: `${inv.number} 売上原価`, source: "請求書", sourceRef: inv.id,
        lines: [{ code: ACC.cogs, debit: cost }, { code: ACC.inventory, credit: cost }],
      });
    // 下書きのまま日数がたってから発行しても、支払期限は発行日から同じ日数（通常30日）にする
    const dueDate = new Date(d.getTime() + Math.max(0, inv.dueDate.getTime() - inv.issueDate.getTime()));
    return tx.invoice.update({ where: { id: inv.id }, data: { status: "ISSUED", issueDate: d, dueDate } });
  });
}

/** 入金登録 → ステータス更新・消込仕訳（現金預金/売掛金） */
export async function recordPayment(companyId: string, invoiceId: string, amount: number, paidOn: Date) {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "Invoice", invoiceId);
    const inv = await tx.invoice.findFirst({ where: { id: invoiceId, companyId } });
    if (!inv) throw new OpError("請求書が見つかりません");
    if (inv.status !== "ISSUED" && inv.status !== "PARTIAL") throw new OpError("発行済みの請求書だけ入金登録できます");
    const rest = inv.total - inv.paid;
    if (!(amount > 0)) throw new OpError("入金額を入力してください");
    if (amount > rest) throw new OpError(`入金額が残額（${rest.toLocaleString()}円）を超えています`);
    await tx.payment.create({ data: { invoiceId: inv.id, amount, paidOn } });
    await postJournal(tx, companyId, {
      date: paidOn, memo: `${inv.number} 入金消込`, source: "入金", sourceRef: inv.id,
      lines: [{ code: ACC.cash, debit: amount }, { code: ACC.ar, credit: amount }],
    });
    const paid = inv.paid + amount;
    return tx.invoice.update({ where: { id: inv.id }, data: { paid, status: paid >= inv.total ? "PAID" : "PARTIAL" } });
  });
}

/** 仕入受領（発注書なしの簡易入庫）→ 在庫加算・移動平均単価・商品/仮払消費税/買掛金 */
export async function receiveStock(companyId: string, productId: string, qty: number, date = new Date(), warehouseId?: string) {
  return db.$transaction(async (tx) => {
    const p = await tx.product.findFirst({ where: { id: productId, companyId }, include: { supplier: { select: { name: true } } } });
    if (!p) throw new OpError("商品が見つかりません");
    if (!(qty > 0)) throw new OpError("数量は1以上にしてください");
    const wh = warehouseId ? await tx.warehouse.findFirst({ where: { id: warehouseId, companyId } }) : await defaultWarehouse(tx, companyId);
    if (!wh) throw new OpError("倉庫が見つかりません");
    await adjustStock(tx, { productId: p.id, warehouseId: wh.id, delta: qty, kind: "入庫", memo: "仕入受領" });
    const amt = p.unitCost * qty, { tax } = taxOnNet([{ amount: amt, taxRate: p.taxRate }]);
    await postJournal(tx, companyId, {
      date, memo: `${p.name} 仕入 ${qty}個${p.supplier ? `（${p.supplier.name}）` : ""}`, source: "入庫", sourceRef: p.id,
      lines: [{ code: ACC.inventory, debit: amt, taxRate: p.taxRate }, { code: ACC.taxPaid, debit: tax, taxRate: p.taxRate }, { code: ACC.ap, credit: amt + tax }],
    });
  });
}

/** 給与確定 → 明細作成・給与手当/預り金/現金預金、会社負担の法定福利費/未払金 */
export async function confirmPayroll(companyId: string, yearMonth: string, payDate: Date) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(yearMonth)) throw new OpError("給与の月を選んでください");
  return db.$transaction(async (tx) => {
    // 確定ボタンの2度押しで、2回目がエラー画面にならないようにする
    await lockRow(tx, "Company", companyId);
    const exists = await tx.payrollRun.findUnique({ where: { companyId_yearMonth: { companyId, yearMonth } } });
    if (exists) throw new OpError(`${yearMonth} の給与はすでに確定しています`);
    const co = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
    const cp = { healthRate: Number(co.healthRate), empInsKind: co.empInsKind, scheduledHours: co.scheduledHours };
    const emps = (await tx.employee.findMany({ where: { companyId, active: true }, include: { attendances: { where: { workDate: { startsWith: yearMonth } } } } })).filter((e) => employedIn(e, yearMonth));
    if (!emps.length) throw new OpError("在籍中の従業員がいません");
    const run = await tx.payrollRun.create({ data: { companyId, yearMonth } });
    let gross = 0, ded = 0, employer = 0;
    for (const e of emps) {
      const p = calcMonthly(e, yearMonth, cp, summarize(e.attendances));
      gross += p.gross; ded += p.deductions;
      employer += p.healthIns + p.careIns + p.childSupport + p.pension + employerEmpIns(yearMonth, co.empInsKind, e.employmentInsured ? p.gross : 0);
      await tx.payslip.create({ data: { runId: run.id, employeeId: e.id, ...p } });
    }
    await postJournal(tx, companyId, {
      date: payDate, memo: `${yearMonth} 給与支給`, source: "給与", sourceRef: run.id,
      lines: [{ code: ACC.salary, debit: gross }, { code: ACC.withheld, credit: ded }, { code: ACC.cash, credit: gross - ded }],
    });
    if (employer > 0)
      await postJournal(tx, companyId, {
        date: payDate, memo: `${yearMonth} 社会保険料・労働保険料（会社負担）`, source: "給与", sourceRef: run.id,
        lines: [{ code: "612", debit: employer }, { code: ACC.accrued, credit: employer }],
      });
    return run;
  });
}

export const invoiceDisplayStatus = (i: { status: string; dueDate: Date }, now = new Date()) =>
  (i.status === "ISSUED" || i.status === "PARTIAL") && isPastDue(i.dueDate, now) ? "OVERDUE" : i.status;

export { ym };
