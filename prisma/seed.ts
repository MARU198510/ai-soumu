import type { Product } from "@prisma/client";
import { db } from "../lib/db";
import { createCompany } from "../lib/company";
import { ACC, postJournal } from "../lib/accounts";
import { confirmOrder, createOrder, issueInvoice, recordPayment, confirmPayroll } from "../lib/ops";
import { adjustStock } from "../lib/stock";
import { completeSale, createPurchaseOrder, payPurchaseOrder, placePurchaseOrder, posTotals, receivePurchaseOrder, taxIncluded } from "../lib/inventory-ops";
import { addDays, lastMonths, parseYmd, todayStr, ymd } from "../lib/format";
import { confirmBonus, grantDueLeave } from "../lib/hr-ops";
import bcrypt from "bcryptjs";

const DEMO_EMAIL = "demo@example.com";

async function main() {
  const old = await db.user.findUnique({ where: { email: DEMO_EMAIL } });
  if (old) {
    await db.journalEntry.deleteMany({ where: { companyId: old.companyId } });
    await db.company.delete({ where: { id: old.companyId } });
  }

  const { company } = await createCompany({ company: "サンプル商事株式会社", adminName: "管理 太郎", email: DEMO_EMAIL, password: "demo-pass-2026" });
  const cid = company.id;
  await db.company.update({ where: { id: cid }, data: { address: "東京都千代田区丸の内1-1-1", phone: "03-5550-0000", invoiceRegNo: "T0000000000000", bankInfo: "サンプル銀行 本店 普通 1234567" } });
  const start = addDays(new Date(), -200);
  await db.$transaction(async (tx) => {
    await postJournal(tx, cid, { date: start, memo: "期首残高", source: "手入力", lines: [{ code: ACC.cash, debit: 10_000_000 }, { code: ACC.capital, credit: 10_000_000 }] });
    await postJournal(tx, cid, { date: start, memo: "期首在庫", source: "手入力", lines: [{ code: ACC.inventory, debit: 3_000_000 }, { code: ACC.cash, credit: 3_000_000 }] });
  });

  const customers = await Promise.all(
    [
      ["株式会社みなと商事", "佐藤 健", "卸売", "03-5550-1101"],
      ["北斗精機株式会社", "鈴木 由美", "製造", "045-555-2202"],
      ["合同会社あおば設計", "高橋 翔", "建設", "06-5550-3303"],
      ["ひかり食品株式会社", "田中 真紀", "食品", "052-555-4404"],
      ["株式会社つばさ物流", "伊藤 大輔", "運輸", "092-555-5505"],
    ].map(([name, contact, industry, phone]) => db.customer.create({ data: { companyId: cid, name, contact, industry, phone } })),
  );
  // 保守サービスの月額請求（過去18か月。予測のデモ用に、ゆるやかな成長と季節の波をつける）
  {
    const SEASON = [1.0, 0.95, 1.15, 1.0, 0.95, 1.0, 1.05, 0.85, 1.0, 1.05, 1.1, 1.3]; // 1月〜12月
    const hist = lastMonths(19).slice(0, 18);
    const now0 = new Date();
    for (const [k, m] of hist.entries()) {
      const mon = Number(m.key.slice(5));
      const amount = Math.round((1_700_000 * (1 + 0.015 * k) * SEASON[mon - 1]) / 1000) * 1000;
      const d = addDays(m.from, 24);
      const c = await db.company.update({ where: { id: cid }, data: { invoiceSeq: { increment: 1 } } });
      const subtotal = amount, tax = Math.floor(amount * 0.1);
      const inv = await db.invoice.create({
        data: {
          companyId: cid, number: c.invoicePrefix + String(c.invoiceSeq).padStart(5, "0"), customerId: customers[k % customers.length].id,
          issueDate: d, dueDate: addDays(d, 30), subtotal, tax, total: subtotal + tax,
          lines: { create: [{ description: `システム保守サービス（${m.label}分）`, qty: 1, unitPrice: amount, taxRate: 10 }] },
        },
      });
      await issueInvoice(cid, inv.id, d);
      const payOn = addDays(d, 28);
      if (payOn < now0) await recordPayment(cid, inv.id, subtotal + tax, payOn);
      // 家賃・水道光熱費・通信費
      await db.$transaction((tx) => postJournal(tx, cid, { date: addDays(m.from, 26), memo: `${m.label} 事務所家賃・光熱費・通信費`, source: "手入力", lines: [{ code: "621", debit: 280_000 }, { code: "631", debit: 38_000 }, { code: "641", debit: 22_000 }, { code: ACC.cash, credit: 340_000 }] }));
    }
  }

  const wh = await db.warehouse.findFirstOrThrow({ where: { companyId: cid, isDefault: true } });
  const shop = await db.warehouse.create({ data: { companyId: cid, name: "渋谷店" } });
  const supA = await db.supplier.create({ data: { companyId: cid, name: "東和電機販売株式会社", contact: "木村 直人", phone: "03-5550-7701", leadDays: 5 } });
  const supB = await db.supplier.create({ data: { companyId: cid, name: "株式会社さくら紙工", contact: "松本 恵", phone: "048-555-7702", leadDays: 3 } });
  const supC = await db.supplier.create({ data: { companyId: cid, name: "丸山食品株式会社", contact: "丸山 渉", phone: "03-5550-7703", leadDays: 4 } });
  const productDefs: [string, string, number, number, number, number, string, number, number?][] = [
    ["P-001", "業務用タブレット", 48000, 32000, 60, 10, supA.id, 4],
    ["P-002", "ラベルプリンター", 36000, 22000, 30, 10, supA.id, 3],
    ["P-003", "バーコードスキャナー", 18000, 9500, 80, 15, supA.id, 6],
    ["P-004", "レシート用紙（20巻）", 4200, 2100, 70, 20, supB.id, 60],
    ["P-005", "キャッシュドロア", 22000, 13000, 30, 5, supA.id, 2],
    ["P-006", "感熱ラベル（10巻）", 2800, 1200, 40, 15, supB.id, 40],
    ["P-007", "ドリップコーヒー（10袋）", 1200, 700, 60, 15, supC.id, 40, 8], // 軽減税率
  ];
  const products: Product[] = [];
  for (const [code, name, unitPrice, unitCost, stock, reorderAt, supplierId, shopQty, taxRate] of productDefs) {
    const p = await db.product.create({ data: { companyId: cid, code, name, unitPrice, unitCost, reorderAt, supplierId, taxRate: taxRate ?? 10 } });
    await db.$transaction(async (tx) => {
      await adjustStock(tx, { productId: p.id, warehouseId: wh.id, delta: stock, kind: "期首", memo: "期首在庫" });
      await adjustStock(tx, { productId: p.id, warehouseId: shop.id, delta: shopQty, kind: "期首", memo: "期首在庫" });
    });
    products.push(p);
  }

  const months = lastMonths(6);
  const now = new Date();
  for (const [k, m] of months.entries()) {
    const n = k === 5 ? 2 : 3 + (k % 2);
    for (let j = 0; j < n; j++) {
      const d = addDays(m.from, 2 + j * 7);
      if (d > now) continue;
      const c = customers[(k + j) % customers.length], p = products[(k * 2 + j) % 6];
      const o = await createOrder(cid, c.id, d, [{ productId: p.id, qty: 3 + ((k + j * 3) % 6) }]);
      const inv = await confirmOrder(cid, o.id, d);
      await issueInvoice(cid, inv.id, d);
      const payOn = addDays(d, 25);
      if (payOn < now && !(k === 3 && j === 0)) await recordPayment(cid, inv.id, inv.total, payOn);
    }
  }
  await createOrder(cid, customers[1].id, now, [{ productId: products[0].id, qty: 4 }, { productId: products[6].id, qty: 3 }]);

  // 発注：入荷済み1件（支払い済み）、発注済み1件
  const po1 = await createPurchaseOrder(cid, { supplierId: supA.id, warehouseId: wh.id, date: addDays(now, -20), lines: [{ productId: products[2].id, qty: 20, unitCost: 9800 }] });
  await placePurchaseOrder(cid, po1.id);
  const rec = await db.purchaseLine.findMany({ where: { poId: po1.id } });
  await receivePurchaseOrder(cid, po1.id, Object.fromEntries(rec.map((l) => [l.id, l.qty])), addDays(now, -15));
  await payPurchaseOrder(cid, po1.id, addDays(now, -10));
  const po2 = await createPurchaseOrder(cid, { supplierId: supA.id, warehouseId: wh.id, date: addDays(now, -2), lines: [{ productId: products[1].id, qty: 15 }, { productId: products[6].id, qty: 30 }] });
  await placePurchaseOrder(cid, po2.id);
  // レジ：直近7日の販売
  for (let k = 6; k >= 0; k--) {
    const day = addDays(now, -k);
    for (let j = 0; j < 3 + (k % 3); j++) {
      const at = new Date(Math.min(day.getTime() - (j * 47 + 30) * 60000, now.getTime() - 60000));
      const cart = [{ productId: products[3].id, qty: 1 + (j % 2) }, ...(j % 3 === 0 ? [{ productId: products[5].id, qty: 2 }] : []), ...(j % 2 ? [{ productId: products[6].id, qty: 1 }] : [])];
      const s = posTotals(cart.map((c) => { const p = products.find((x) => x.id === c.productId)!; return { qty: c.qty, unitPrice: taxIncluded(p.unitPrice, p.taxRate), taxRate: p.taxRate }; }));
      const method = (["現金", "カード", "QR"] as const)[j % 3];
      await completeSale(cid, { warehouseId: shop.id, cart, method, received: method === "現金" ? Math.ceil(s.total / 1000) * 1000 : s.total, cashier: "山本 さくら", at });
    }
  }

  // 在庫を目安以下に（自動発注のデモ用）
  await db.$transaction(async (tx) => {
    const p = await tx.product.findUniqueOrThrow({ where: { id: products[4].id } });
    await adjustStock(tx, { productId: p.id, warehouseId: wh.id, delta: 3 - p.stock, kind: "出庫", memo: "社内で使用" });
  });

  const empData = [
    { code: "E001", name: "山本 さくら", department: "営業部", jobTitle: "営業", gender: "女性", baseSalary: 320000, commute: 12000, positionAllowance: 20000, familyAllowance: 0, dependents: 0, residentTaxMonthly: 15800, birthDate: "1994-06-12", hiredOn: "2023-04-01", address: "東京都世田谷区桜1-2-3" },
    { code: "E002", name: "中村 拓也", department: "経理部", jobTitle: "経理", gender: "男性", baseSalary: 290000, commute: 8000, positionAllowance: 0, familyAllowance: 10000, dependents: 2, residentTaxMonthly: 9200, birthDate: "1979-11-03", hiredOn: "2019-10-01", address: "神奈川県川崎市中原区1-4-5" },
    { code: "E003", name: "小林 彩", department: "物流部", jobTitle: "倉庫管理", gender: "女性", baseSalary: 260000, commute: 15000, positionAllowance: 0, familyAllowance: 0, dependents: 0, residentTaxMonthly: 0, birthDate: "2001-02-20", hiredOn: "2026-04-01", address: "埼玉県川口市本町2-6-7" },
  ];
  const emps = [];
  for (const x of empData)
    emps.push(await db.employee.create({ data: { companyId: cid, ...x, birthDate: parseYmd(x.birthDate), hiredOn: parseYmd(x.hiredOn) } }));
  await db.user.create({ data: { companyId: cid, email: "staff@example.com", name: emps[0].name, role: "EMPLOYEE", employeeId: emps[0].id, canUsePos: true, passwordHash: await bcrypt.hash("staff-pass-2026", 10) } });

  // 4月から今日までの勤怠（平日、入社日以降）
  const today = todayStr();
  for (let d = parseYmd(`${today.slice(0, 4)}-04-01`); d.getTime() < now.getTime(); d = addDays(d, 1)) {
    const key = new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
    const dow = new Date(key + "T12:00:00+09:00").getUTCDay();
    if (dow === 0 || dow === 6 || key === today) continue;
    const dd = Number(key.slice(8));
    for (const [i, e] of emps.entries()) {
      if (key < ymd(e.hiredOn!)) continue;
      if ((dd + i * 5) % 23 === 0) continue; // ときどき休み
      const outH = 18 + ((i + dd) % 3) + (i === 0 && dd % 4 === 0 ? 3 : 0);
      await db.attendance.create({ data: { employeeId: e.id, workDate: key, clockIn: new Date(`${key}T09:0${i}:00+09:00`), clockOut: new Date(`${key}T${String(outH).padStart(2, "0")}:${i}5:00+09:00`) } });
    }
  }
  // 4月から前月までの給与は確定済み
  const y0 = Number(today.slice(0, 4)), m0 = Number(today.slice(5, 7));
  for (let m = 4; m < m0; m++) {
    const ym = `${y0}-${String(m).padStart(2, "0")}`;
    await confirmPayroll(cid, ym, parseYmd(`${ym}-25`));
  }
  if (m0 > 7) await confirmBonus(cid, "夏季賞与", parseYmd(`${y0}-07-10`), { [emps[0].id]: 500000, [emps[1].id]: 450000, [emps[2].id]: 150000 });
  // 有給休暇
  await grantDueLeave(cid, now);
  for (const [i, dd] of [[0, "05-02"], [0, "08-14"], [1, "06-20"], [1, "09-12"], [1, "11-21"]] as [number, string][])
    await db.leaveRequest.create({ data: { employeeId: emps[i].id, date: `${y0}-${dd}`, days: 1, status: "承認" } });
  await db.leaveRequest.create({ data: { employeeId: emps[0].id, date: ymd(addDays(now, 10)), days: 1, reason: "私用のため", status: "申請中" } });
  await db.auditLog.create({ data: { companyId: cid, userName: "システム", action: "サンプルデータを作成" } });
  console.log("seed ok: demo@example.com / demo-pass-2026, staff@example.com / staff-pass-2026");
}

main().finally(() => db.$disconnect());
