import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStatement, parseDate, parseAmount, yymmdd } from "./parse";
import { keywordOf, norm, splitTax, suggest, type OpenInvoice } from "./match";

const NOW = new Date("2026-12-14T03:00:00Z");
const enc = (s: string) => new TextEncoder().encode(s);

test("日付と金額の読み取り", () => {
  assert.equal(parseDate("2026/12/01")?.toISOString(), "2026-11-30T15:00:00.000Z");
  assert.equal(parseDate("2026年1月5日")?.toISOString(), "2026-01-04T15:00:00.000Z");
  assert.equal(parseDate("R08.12.01")?.toISOString(), "2026-11-30T15:00:00.000Z");
  assert.equal(parseDate("20261201")?.toISOString(), "2026-11-30T15:00:00.000Z");
  assert.equal(yymmdd("081201", NOW)?.toISOString(), "2026-11-30T15:00:00.000Z"); // 令和8年
  assert.equal(yymmdd("261201", NOW)?.toISOString(), "2026-11-30T15:00:00.000Z"); // 西暦下2桁
  assert.equal(parseDate("2026/02/30"), null);
  assert.equal(parseAmount("¥1,234"), 1234);
  assert.equal(parseAmount("△500"), -500);
  assert.equal(parseAmount(""), null);
});

test("入金・出金が別の列のCSV（新しい順）", () => {
  const csv = "口座番号,1234567\n\n日付,摘要,お支払金額,お預り金額,差引残高\n2026/12/10,ﾌﾘｺﾐ ｶ)ﾔﾏﾀﾞｼﾖｳｼﾞ,,\"110,000\",\"610,000\"\n2026/12/05,ﾃﾞﾝｷﾘﾖｳｷﾝ,\"11,000\",,\"500,000\"\n";
  const r = parseStatement(enc(csv), undefined, NOW);
  assert.equal(r.format, "csv");
  assert.equal(r.txns.length, 2);
  assert.equal(r.txns[0].amount, 110000);
  assert.equal(r.txns[1].amount, -11000);
  assert.equal(r.closingBalance, 610000);
});

test("金額1列＋入出金区分のCSV", () => {
  const csv = "取引日,入出金区分,金額,内容,残高\n2026-12-01,入金,5000,リソク,5000\n2026-12-02,出金,2000,ATM,3000\n";
  const r = parseStatement(enc(csv), undefined, NOW);
  assert.deepEqual(r.txns.map((t) => t.amount), [5000, -2000]);
  assert.equal(r.closingBalance, 3000);
});

test("列を判定できないときは列番号で指定できる", () => {
  const csv = "a,b,c,d\n2026/12/01,テスト,100,\n2026/12/02,テスト2,,200\n";
  assert.throws(() => parseStatement(enc(csv), undefined, NOW), /列/);
  const r = parseStatement(enc(csv), { header: 0, date: 0, deposit: 2, withdrawal: 3, desc: [1] }, NOW);
  assert.deepEqual(r.txns.map((t) => t.amount), [100, -200]);
});

test("同じ内容の明細が2件あっても別のものとして扱う", () => {
  const csv = "日付,摘要,出金,入金\n2026/12/01,テスウリヨウ,220,\n2026/12/01,テスウリヨウ,220,\n";
  const r = parseStatement(enc(csv), undefined, NOW);
  assert.equal(new Set(r.txns.map((t) => t.key)).size, 2);
});

function zenginRecord(parts: [number, string][]) {
  const b = Buffer.alloc(200, 0x20);
  for (const [pos, v] of parts) Buffer.from(v, "latin1").copy(b, pos - 1);
  return b;
}
test("全銀形式（固定長200バイト）", () => {
  const recs = [
    zenginRecord([[1, "1"], [2, "03"], [4, "0"], [5, "081214"], [11, "081201"], [17, "081214"], [23, "0310"], [42, "101"], [63, "1"], [64, "0001234567"], [114, "0"], [116, "00000001000000"]]),
    zenginRecord([[1, "2"], [2, "00000001"], [10, "081210"], [16, "081210"], [22, "1"], [23, "11"], [25, "000000110000"], [82, "\xB6)\xD4\xCF\xC0\xDE"]]), // ｶ)ﾔﾏﾀﾞ
    zenginRecord([[1, "2"], [2, "00000002"], [10, "081211"], [16, "081211"], [22, "2"], [23, "14"], [25, "000000000440"], [160, "\xC3\xBD\xB3\xD8\xAE\xB3"]]), // ﾃｽｳﾘｮｳ
    zenginRecord([[1, "8"], [2, "000001"], [8, "0000000110000"], [21, "000001"], [27, "0000000000440"], [40, "0"], [41, "00000001109560"], [55, "0000002"]]),
    zenginRecord([[1, "9"], [2, "0000000005"], [12, "00001"]]),
  ];
  const buf = new Uint8Array(Buffer.concat(recs.flatMap((r) => [r, Buffer.from("\r\n")])));
  const r = parseStatement(buf, undefined, NOW);
  assert.equal(r.format, "zengin");
  assert.equal(r.number, "1234567");
  assert.equal(r.kind, "普通");
  assert.deepEqual(r.txns.map((t) => t.amount), [110000, -440]);
  assert.equal(r.txns[0].description, "ｶ)ﾔﾏﾀﾞ");
  assert.equal(r.txns[1].balance, 1109560);
  assert.equal(r.closingBalance, 1109560);
  assert.deepEqual(r.warnings, []);
});

test("名義をそろえる", () => {
  assert.equal(norm("ﾌﾘｺﾐ ｶ)ﾔﾏﾀﾞｼｮｳｼﾞ"), "フリコミヤマダシヨウジ");
  assert.equal(norm("株式会社ABC"), "ABC");
  assert.equal(keywordOf("ﾄｳｷﾖｳﾃﾞﾝﾘﾖｸ 12ｶﾞﾂﾌﾞﾝ"), "トウキヨウデンリヨク");
  assert.deepEqual(splitTax(11000), { net: 10000, tax: 1000 });
});

const inv = (o: Partial<OpenInvoice>): OpenInvoice => ({ id: "i1", number: "INV-0001", customerId: "c1", customerName: "山田商事株式会社", payerName: "ﾔﾏﾀﾞｼﾖｳｼﾞ", rest: 110000, dueDate: new Date("2026-12-31"), ...o });

test("入金の消込候補", () => {
  const t = { date: NOW, amount: 110000, description: "ﾌﾘｺﾐ ｶ)ﾔﾏﾀﾞｼﾖｳｼﾞ" };
  const s = suggest(t, { invoices: [inv({}), inv({ id: "i2", number: "INV-0002", payerName: "ｻﾄｳ", customerName: "佐藤", rest: 110000 })], journals: [], rules: [] });
  assert.equal(s[0].kind, "invoice");
  assert.ok(s[0].sure && s[0].kind === "invoice" && s[0].invoiceId === "i1");
  // 手数料を引いて振り込まれた
  const s2 = suggest({ ...t, amount: 109560 }, { invoices: [inv({})], journals: [], rules: [] });
  assert.ok(s2[0].kind === "invoice" && s2[0].fee === 440);
  // 名義不明で金額だけ一致
  const s3 = suggest({ ...t, description: "ﾌﾘｺﾐ ﾀﾅｶ" }, { invoices: [inv({})], journals: [], rules: [] });
  assert.ok(s3[0].kind === "invoice" && !s3[0].sure);
});

test("出金の仕訳候補", () => {
  const t = { date: NOW, amount: -330000, description: "ｷﾕｳﾖ" };
  const s = suggest(t, { invoices: [], journals: [{ id: "j1", date: new Date("2026-12-10"), amount: -330000, memo: "12月 給与" }], rules: [] });
  assert.ok(s[0].kind === "journal" && s[0].sure);
  const e = suggest({ date: NOW, amount: -5500, description: "ﾄｳｷﾖｳﾃﾞﾝﾘﾖｸ" }, { invoices: [], journals: [], rules: [] });
  assert.ok(e[0].kind === "account" && e[0].accountCode === "631" && e[0].taxIncluded);
  const learned = suggest({ date: NOW, amount: -5500, description: "ﾄｳｷﾖｳﾃﾞﾝﾘﾖｸ" }, { invoices: [], journals: [], rules: [{ id: "r", keyword: "トウキヨウデンリヨク", direction: "out", accountCode: "699", taxIncluded: false }] });
  assert.ok(learned[0].kind === "account" && learned[0].accountCode === "699" && learned[0].sure);
  const sup = suggest({ date: NOW, amount: -50000, description: "ｽｽﾞｷｻﾝｷﾞﾖｳ" }, { invoices: [], journals: [], rules: [], suppliers: [{ name: "鈴木産業", payeeName: "ｽｽﾞｷｻﾝｷﾞﾖｳ" }] });
  assert.ok(sup[0].kind === "account" && sup[0].accountCode === "211");
});
