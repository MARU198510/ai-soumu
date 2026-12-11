import { db } from "../lib/db";
import { createCompany } from "../lib/company";
import { ACC, postJournal } from "../lib/accounts";
import { confirmOrder, createOrder, issueInvoice, recordPayment, confirmPayroll } from "../lib/ops";
import { addDays, lastMonths, parseYmd, todayStr } from "../lib/format";
import bcrypt from "bcryptjs";

const DEMO_EMAIL = "demo@example.com";

async function main() {
  const old = await db.user.findUnique({ where: { email: DEMO_EMAIL } });
  if (old) await db.company.delete({ where: { id: old.companyId } });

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
  const products = await Promise.all(
    [
      ["P-001", "業務用タブレット", 48000, 32000, 60, 10],
      ["P-002", "ラベルプリンター", 36000, 22000, 30, 10],
      ["P-003", "バーコードスキャナー", 18000, 9500, 80, 15],
      ["P-004", "レシート用紙（20巻）", 4200, 2100, 70, 20],
      ["P-005", "キャッシュドロア", 22000, 13000, 30, 5],
    ].map(([code, name, unitPrice, unitCost, stock, reorderAt]) =>
      db.product.create({ data: { companyId: cid, code: code as string, name: name as string, unitPrice: unitPrice as number, unitCost: unitCost as number, stock: stock as number, reorderAt: reorderAt as number } }),
    ),
  );

  const months = lastMonths(6);
  const now = new Date();
  for (const [k, m] of months.entries()) {
    const n = k === 5 ? 2 : 3 + (k % 2);
    for (let j = 0; j < n; j++) {
      const d = addDays(m.from, 2 + j * 7);
      if (d > now) continue;
      const c = customers[(k + j) % customers.length], p = products[(k * 2 + j) % products.length];
      const o = await createOrder(cid, c.id, d, [{ productId: p.id, qty: 3 + ((k + j * 3) % 6) }]);
      const inv = await confirmOrder(cid, o.id, d);
      await issueInvoice(cid, inv.id, d);
      const payOn = addDays(d, 25);
      if (payOn < now && !(k === 3 && j === 0)) await recordPayment(cid, inv.id, inv.total, payOn);
    }
  }
  await createOrder(cid, customers[1].id, now, [{ productId: products[0].id, qty: 4 }]);
  await db.product.update({ where: { id: products[3].id }, data: { stock: 12 } });

  const empData: [string, string, string, number, number][] = [
    ["E001", "山本 さくら", "営業部", 320000, 12000],
    ["E002", "中村 拓也", "経理部", 290000, 8000],
    ["E003", "小林 彩", "物流部", 260000, 15000],
  ];
  const emps = [];
  for (const [code, name, department, baseSalary, commute] of empData)
    emps.push(await db.employee.create({ data: { companyId: cid, code, name, department, baseSalary, commute, hiredOn: parseYmd("2023-04-01") } }));
  await db.user.create({ data: { companyId: cid, email: "staff@example.com", name: emps[0].name, role: "EMPLOYEE", employeeId: emps[0].id, passwordHash: await bcrypt.hash("staff-pass-2026", 10) } });

  // 今月の勤怠（平日）
  const today = todayStr();
  const ms = months[5].from;
  for (let d = new Date(ms); d.getTime() < now.getTime(); d = addDays(d, 1)) {
    const key = new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
    const dow = new Date(key + "T12:00:00+09:00").getUTCDay();
    if (dow === 0 || dow === 6 || key === today) continue;
    for (const [i, e] of emps.entries()) {
      const outH = 18 + ((i + d.getUTCDate()) % 3);
      await db.attendance.create({ data: { employeeId: e.id, workDate: key, clockIn: new Date(`${key}T09:0${i}:00+09:00`), clockOut: new Date(`${key}T${outH}:${i}5:00+09:00`) } });
    }
  }
  // 前月の給与は確定済み
  await confirmPayroll(cid, months[4].key, addDays(months[5].from, 24));
  await db.auditLog.create({ data: { companyId: cid, userName: "システム", action: "サンプルデータを作成" } });
  console.log("seed ok: demo@example.com / demo-pass-2026, staff@example.com / staff-pass-2026");
}

main().finally(() => db.$disconnect());
