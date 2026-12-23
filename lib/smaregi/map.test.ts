import { test } from "node:test";
import assert from "node:assert/strict";
import { exTax, mapTransaction, productHash, productPayload, saleJournalLines, smDate, smTaxRate, splitRange, txKind, updateBody } from "./map";
import { splitByRate } from "../tax";

const ACC = { cash: "111", ar: "131", sales: "411", taxReceived: "241" };
const base = { transactionHeadId: "101", transactionDateTime: "2026-12-14T10:15:00+09:00", storeId: "1", transactionHeadDivision: "1", cancelDivision: "0" };

const bal = (ls: { debit?: number; credit?: number }[]) => [ls.reduce((a, l) => a + (l.debit ?? 0), 0), ls.reduce((a, l) => a + (l.credit ?? 0), 0)];

test("現金の売上：税抜・税・お釣り・仕訳", () => {
  const m = mapTransaction({ ...base, total: "1100", taxInclude: "100", taxExclude: "0", cashTotal: "1100", creditTotal: "0", deposit: "2000", change: "900", staffName: "山田",
    details: [{ productId: "9", productCode: "A-1", productName: "コーヒー豆", quantity: "2", salesPrice: "550", taxRate: "10" }] });
  assert.equal(m.number, "SR-101");
  assert.equal(m.method, "現金");
  assert.deepEqual([m.subtotal, m.tax, m.total, m.received, m.change], [1000, 100, 1100, 2000, 900]);
  assert.equal(m.lines[0].qty, 2);
  const j = saleJournalLines(m, ACC);
  assert.deepEqual(j, [{ code: "111", debit: 1100 }, { code: "411", credit: 1000 }, { code: "241", credit: 100 }]);
});

test("カードと現金の併用は現金分だけ現金、残りは売掛金", () => {
  const m = mapTransaction({ ...base, total: "3300", taxInclude: "300", cashTotal: "1000", creditTotal: "2300" });
  assert.equal(m.method, "現金＋カード等");
  const j = saleJournalLines(m, ACC);
  assert.deepEqual(j, [{ code: "111", debit: 1000 }, { code: "131", debit: 2300 }, { code: "411", credit: 3000 }, { code: "241", credit: 300 }]);
  const [d, c] = bal(j); assert.equal(d, c);
});

test("外税の取引も税抜を正しく出す", () => {
  const m = mapTransaction({ ...base, total: "1080", taxInclude: "0", taxExclude: "80", cashTotal: "0", creditTotal: "1080" });
  assert.deepEqual([m.subtotal, m.tax, m.method], [1000, 80, "カード"]);
});

test("返品（マイナス）は貸借を逆にする", () => {
  const m = mapTransaction({ ...base, total: "-550", taxInclude: "-50", cashTotal: "-550", details: [{ productId: "9", quantity: "-1", salesPrice: "550" }] });
  assert.equal(m.lines[0].qty, -1);
  const j = saleJournalLines(m, ACC);
  assert.deepEqual(j, [{ code: "111", credit: 550 }, { code: "411", debit: 500 }, { code: "241", debit: 50 }]);
});

test("取り込む対象の判定", () => {
  assert.equal(txKind({ ...base, total: "0" }), "sale");
  assert.equal(txKind({ ...base, total: "0", cancelDivision: "1" }), "cancelled");
  assert.equal(txKind({ ...base, total: "0", transactionHeadDivision: "2" }), "skip");
});

test("商品の送信内容は税込価格・内税", () => {
  const p = productPayload({ code: "A-1", name: "コーヒー豆", unitPrice: 1000, unitCost: 600 }, (n) => Math.floor(n * 1.1));
  assert.deepEqual(p, { productCode: "A-1", productName: "コーヒー豆", price: "1100", cost: "600", taxDivision: "0" });
  assert.equal(productHash(p), "A-1|コーヒー豆|1100|600|0");
  assert.equal(exTax(1100, "0"), 1000);
  assert.equal(exTax(1000, "1"), 1000);
});

test("日時と期間の分割", () => {
  assert.equal(smDate(new Date("2026-12-14T01:00:00Z")), "2026-12-14T10:00:00+09:00");
  const r = splitRange(new Date("2026-10-01T00:00:00Z"), new Date("2026-12-14T00:00:00Z"));
  assert.equal(r.length, 3);
  assert.equal(r[2][1].toISOString(), "2026-12-14T00:00:00.000Z");
});

test("軽減税率の商品は税込8%・軽減税率IDつきで送り、標準に戻すときは指定を消す", () => {
  const incl = (n: number, r = 10) => Math.floor((n * (100 + r)) / 100);
  const base8 = { code: "C-1", name: "コーヒー", unitPrice: 1200, unitCost: 700 };
  const p8 = productPayload({ ...base8, taxRate: 8 }, incl), p10 = productPayload({ ...base8, taxRate: 10 }, incl);
  assert.deepEqual([p8.price, p8.reduceTaxId, p8.useCategoryReduceTax], ["1296", "10000001", "0"]);
  assert.deepEqual([updateBody(p10, productHash(p8)).reduceTaxId, updateBody(p10, productHash(p8)).useCategoryReduceTax], [null, "0"]);
  assert.equal("reduceTaxId" in updateBody(p10, productHash(p10)), false);
  assert.deepEqual([smTaxRate("10000001"), smTaxRate(10000003), smTaxRate("10000002"), smTaxRate(null)], [8, 8, 10, 10]);
  assert.equal(exTax(1296, "0", 8), 1200);
});

test("8%と10%が混ざった会計は税率ごとに仕訳", () => {
  const m = mapTransaction({ ...base, total: "2180", taxInclude: "180", cashTotal: "2180", details: [
    { productId: "1", quantity: "1", salesPrice: "1100", taxRate: "10" }, { productId: "2", quantity: "1", salesPrice: "1080", taxRate: "8" }] });
  assert.deepEqual(saleJournalLines(m, ACC, splitByRate(m.lines, m.total, m.tax)), [
    { code: "111", debit: 2180 }, { code: "411", credit: 1000, taxRate: 10 }, { code: "241", credit: 100, taxRate: 10 }, { code: "411", credit: 1000, taxRate: 8 }, { code: "241", credit: 80, taxRate: 8 }]);
});
