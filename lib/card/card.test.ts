import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCardStatement } from "./parse";
import { matchCardPayment, suggestCard } from "./match";
import { norm } from "../bank/match";

const NOW = new Date("2026-12-14T03:00:00Z");
const enc = (s: string) => new TextEncoder().encode(s);
const day = (s: string) => new Date(`${s}T00:00:00+09:00`);

test("三井住友カード（Vpass）：見出しなし、1行目は名義とカード番号", () => {
  const csv = "王丸 様,4980-****-****-1234,三井住友カード（NL）\n2026/11/03,AMAZON.CO.JP,3980,１,１,3980,\n2026/11/10,ENEOS ｻｰﾋﾞｽｽﾃｰｼｮﾝ,6200,１,１,6200,\n2026/11/15,ﾊﾟｿｺﾝ ｼｮｯﾌﾟ,120000,３,１,40000,\n,,,,,50180,\n";
  const r = parseCardStatement(enc(csv), { now: NOW });
  assert.equal(r.issuer, "smbc");
  assert.equal(r.last4, "1234");
  assert.equal(r.txns.length, 3);
  assert.deepEqual(r.txns.map((t) => t.amount), [3980, 6200, 120000]);
  assert.deepEqual(r.txns.map((t) => t.payAmount), [3980, 6200, 40000]);
});

test("JCB（MyJCB）：上にお支払日、見出しは「ご利用日・ご利用先など・ご利用金額」", () => {
  const csv = [
    "今回のお支払日,2026年12月10日",
    "今回のお支払金額合計(￥),\"13,200\"",
    "",
    "ご利用者,カテゴリ,ご利用日,ご利用先など,ご利用金額(￥),支払区分,今回回数,訂正サイン,お支払い金額(￥),国内／海外,摘要,備考",
    "本人,ショッピング,2026/10/20,スターバックス,\"1,200\",1回払い,,,\"1,200\",国内,,",
    "本人,ショッピング,2026/10/25,ZOOM.US,\"12,000\",1回払い,,,\"12,000\",海外,,",
  ].join("\r\n");
  const r = parseCardStatement(enc(csv), { now: NOW });
  assert.equal(r.issuer, "jcb");
  assert.equal(r.payDate?.toISOString(), day("2026-12-10").toISOString());
  assert.equal(r.total, 13200);
  assert.equal(r.txns.length, 2);
  assert.equal(r.txns[0].userName, "本人");
  assert.equal(r.txns[1].overseas, true);
  assert.equal(r.warnings.length, 0);
});

test("楽天カード：「12月支払金額」の列から引落月がわかる", () => {
  const csv = "\"利用日\",\"利用店名・商品名\",\"利用者\",\"支払方法\",\"利用金額\",\"支払手数料\",\"支払総額\",\"12月支払金額\",\"1月繰越残高\",\"新規サイン\"\n\"2026/11/02\",\"楽天市場\",\"本人\",\"1回払い\",\"5500\",\"0\",\"5500\",\"5500\",\"0\",\"*\"\n\"2026/11/05\",\"ＪＲ東日本　モバイルＳｕｉｃａ\",\"本人\",\"1回払い\",\"3000\",\"0\",\"3000\",\"3000\",\"0\",\"*\"\n";
  const r = parseCardStatement(enc(csv), { now: NOW, fileName: "enavi202612(1234).csv" });
  assert.equal(r.issuer, "rakuten");
  assert.equal(r.payDate?.toISOString(), day("2026-12-27").toISOString());
  assert.deepEqual(r.txns.map((t) => t.payAmount), [5500, 3000]);
});

test("アメックス：返品はマイナス、「お支払いありがとうございます」は飛ばす", () => {
  const csv = "ご利用日,データ処理日,ご利用内容,金額\n2026/11/01,2026/11/02,ANA.CO.JP,\"32,000\"\n2026/11/05,2026/11/06,AMAZON.CO.JP,-1980\n2026/11/10,2026/11/10,お支払いありがとうございます,-50000\n";
  const r = parseCardStatement(enc(csv), { now: NOW, fileName: "activity.csv" });
  assert.deepEqual(r.txns.map((t) => [t.merchant, t.amount]), [["ANA.CO.JP", 32000], ["AMAZON.CO.JP", -1980]]);
});

test("セゾン（Netアンサー）：上にカード名称とお支払日", () => {
  const buf = Buffer.from("g0qBW4NolryPzCyDWoNdg5ODSoFbg2iDQ4OTg16BW4Npg1aDh4Npg4sNCoKojniVpZP6LDIwMjcvMDEvMDQNCo2hifGCspC/i4GKeiw4ODAwDQoNCpeYl3CT+iyCspeYl3CTWJa8i3mC0Y+klWmWvCyWe5BsgUWJxpGwi+aVqiyOeJWli+aVqpa8j8wskveRT5P8i+CL5pWqLJeYl3CL4Ip6LJT1jWwNCjIwMjYvMTEvMjAsk4yLnpNkl82DR4Npg1eBW4NwgVuDZ4NpgVsslnuQbCwxifEsLDg4MDAsDQo=", "base64"); // Shift_JIS
  const r = parseCardStatement(new Uint8Array(buf), { now: NOW });
  assert.equal(r.issuer, "saison");
  assert.equal(r.payDate?.toISOString(), day("2027-01-04").toISOString());
  assert.equal(r.total, 8800);
  assert.equal(r.txns[0].amount, 8800);
});

test("列番号の指定", () => {
  const csv = "a,b,c\n2026/11/01,店,1000\n";
  const r = parseCardStatement(enc(csv), { now: NOW, mapping: { header: 0, date: 0, merchant: [1], amount: 2 } });
  assert.equal(r.txns[0].amount, 1000);
});

test("勘定科目の提案：覚えたルールが優先、よくある利用先、海外は消費税なし", () => {
  assert.equal(suggestCard({ merchant: "AMAZON WEB SERVICES", amount: 5000 }, [])?.accountCode, "641");
  assert.equal(suggestCard({ merchant: "AMAZON.CO.JP", amount: 5000 }, [])?.accountCode, "651");
  assert.equal(suggestCard({ merchant: "ＪＲ東日本　モバイルＳｕｉｃａ", amount: 3000 }, [])?.accountCode, "671");
  assert.equal(suggestCard({ merchant: "ガスト 新宿店", amount: 3000 }, []), null);
  const ov = suggestCard({ merchant: "ZOOM.US", amount: 12000, overseas: true }, []);
  assert.equal(ov?.taxIncluded, false);
  const learned = suggestCard({ merchant: "AMAZON.CO.JP", amount: 5000 }, [{ id: "r1", keyword: norm("AMAZON"), direction: "out", accountCode: "141", taxIncluded: true }]);
  assert.deepEqual([learned?.accountCode, learned?.sure], ["141", true]);
});

test("銀行明細の引落しとカードの請求額の照合", () => {
  const bills = [
    { cardId: "c1", cardName: "三井住友", keywords: [norm("ミツイスミトモカ-ド")], payDate: day("2026-12-10"), total: 50180, count: 3 },
    { cardId: "c2", cardName: "JCB", keywords: [norm("JCB")], payDate: day("2026-12-10"), total: 13200, count: 2 },
  ];
  const a = matchCardPayment({ date: day("2026-12-10"), amount: -50180, description: "ﾐﾂｲｽﾐﾄﾓｶｰﾄﾞ (ｶ" }, bills);
  assert.equal(a[0].cardId, "c1");
  assert.equal(a[0].sure, true);
  // 金額が違う：候補（確実ではない）
  const b = matchCardPayment({ date: day("2026-12-10"), amount: -14000, description: "JCB" }, bills);
  assert.deepEqual([b[0].cardId, b[0].sure], ["c2", false]);
  // 入金は対象外
  assert.equal(matchCardPayment({ date: day("2026-12-10"), amount: 50180, description: "ﾐﾂｲｽﾐﾄﾓｶｰﾄﾞ" }, bills).length, 0);
});
