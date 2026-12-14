// スマレジ・プラットフォームAPIの模擬サーバー（実際のキーがなくても連携を試せます）
//   node scripts/smaregi-mock.mjs            … http://localhost:4010 で起動
//   .env に SMAREGI_BASE_URL=http://localhost:4010 と、契約ID・クライアントID・シークレット（何でも可）を書くと AI総務がここにつながります
//   試験用: POST /_mock/sale {storeId, items:[{productId, qty}], pay:"cash"|"card"} で会計、POST /_mock/cancel/{取引ID} で取消
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_PORT || 4010);
const stores = [{ storeId: "1", storeCode: "S1", storeName: "渋谷店" }, { storeId: "2", storeCode: "S2", storeName: "新宿店" }];
const categories = [{ categoryId: "1", categoryName: "店頭商品" }, { categoryId: "2", categoryName: "消耗品" }];
const now = () => { const j = new Date(Date.now() + 9 * 3600e3); return j.toISOString().slice(0, 19) + "+09:00"; };
let seqP = 8000, seqT = 100;
const products = [
  { productId: String(++seqP), productCode: "P-004", productName: "レシート用紙（20巻）", price: "4620", cost: "2500", taxDivision: "0", categoryId: "2", stockControlDivision: "0", updDateTime: now() },
  { productId: String(++seqP), productCode: "P-101", productName: "店頭限定トートバッグ", price: "1650", cost: "600", taxDivision: "0", categoryId: "1", stockControlDivision: "0", updDateTime: now() },
];
const stock = new Map(); // `${productId}|${storeId}` → 数
const transactions = [];
const tokens = new Set();
const calls = [];

const send = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(body === undefined ? "" : JSON.stringify(body)); };
const readBody = (req) => new Promise((r) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => r(d)); });
const page = (rows, q) => { const limit = Math.min(Number(q.get("limit") || 100), 1000), p = Number(q.get("page") || 1); return rows.slice((p - 1) * limit, p * limit); };
const pick = (o, q) => { const f = q.get("fields"); if (!f) return o; const out = {}; for (const k of f.split(",")) if (k in o) out[k] = o[k]; if (o.details) out.details = o.details; return out; };
const inRange = (v, a, b) => (!a || v >= a) && (!b || v <= b);

function makeSale(storeId, items, pay) {
  const details = items.map((it, i) => {
    const p = products.find((x) => x.productId === String(it.productId));
    const k = `${p.productId}|${storeId}`;
    stock.set(k, (stock.get(k) ?? 0) - it.qty);
    return { transactionDetailId: String(i + 1), productId: p.productId, productCode: p.productCode, productName: p.productName, price: p.price, salesPrice: p.price, quantity: String(it.qty), cost: p.cost, taxRate: "10", taxDivision: "0" };
  });
  const total = details.reduce((a, d) => a + Number(d.salesPrice) * Number(d.quantity), 0);
  const tax = Math.floor((total * 10) / 110);
  const t = {
    transactionHeadId: String(++seqT), transactionDateTime: now(), transactionHeadDivision: "1", cancelDivision: "0", disposeDivision: "0", updDateTime: now(), storeId: String(storeId),
    staffName: "スマレジ店員", total: String(total), subtotal: String(total), taxInclude: String(tax), taxExclude: "0",
    cashTotal: pay === "cash" ? String(total) : "0", creditTotal: pay === "cash" ? "0" : String(total), deposit: pay === "cash" ? String(Math.ceil(total / 1000) * 1000) : String(total), details,
  };
  transactions.push(t);
  return t;
}

createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const q = url.searchParams;
  const raw = await readBody(req);
  const body = raw ? (() => { try { return JSON.parse(raw); } catch { return Object.fromEntries(new URLSearchParams(raw)); } })() : {};
  calls.push(`${req.method} ${url.pathname}`);
  let m;
  if ((m = url.pathname.match(/^\/id\/app\/([^/]+)\/token$/)) && req.method === "POST") {
    if (!(req.headers.authorization || "").startsWith("Basic ")) return send(res, 401, { title: "Unauthorized" });
    if (body.grant_type !== "client_credentials") return send(res, 400, { title: "invalid grant_type" });
    const t = "mock-" + Math.random().toString(36).slice(2);
    tokens.add(t);
    return send(res, 200, { access_token: t, token_type: "Bearer", expires_in: 3600, scope: body.scope });
  }
  if (url.pathname.startsWith("/_mock/")) {
    if (url.pathname === "/_mock/sale") return send(res, 200, makeSale(body.storeId ?? "1", body.items, body.pay));
    if ((m = url.pathname.match(/^\/_mock\/cancel\/(\d+)$/))) {
      const t = transactions.find((x) => x.transactionHeadId === m[1]);
      t.cancelDivision = "1"; t.updDateTime = now();
      for (const d of t.details) { const k = `${d.productId}|${t.storeId}`; stock.set(k, (stock.get(k) ?? 0) + Number(d.quantity)); }
      return send(res, 200, t);
    }
    if (url.pathname === "/_mock/state") return send(res, 200, { products, stock: Object.fromEntries(stock), transactions: transactions.length, calls });
    return send(res, 404, {});
  }
  if (!(m = url.pathname.match(/^\/api\/([^/]+)\/pos(\/.*)$/))) return send(res, 404, { title: "Not Found" });
  const tok = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (!tokens.has(tok)) return send(res, 401, { title: "Unauthorized" });
  const path = m[2];
  if (path === "/stores" && req.method === "GET") return send(res, 200, page(stores, q).map((s) => pick(s, q)));
  if (path === "/categories" && req.method === "GET") return send(res, 200, page(categories, q).map((s) => pick(s, q)));
  if (path === "/products" && req.method === "GET") {
    let rows = products;
    if (q.get("product_code")) rows = rows.filter((p) => p.productCode === q.get("product_code"));
    return send(res, 200, page(rows, q).map((p) => pick(p, q)));
  }
  if (path === "/products" && req.method === "POST") {
    if (!body.categoryId || !body.productName || body.price === undefined) return send(res, 400, { title: "Bad Request", detail: "categoryId, productName, price は必須です" });
    if (body.productCode && products.some((p) => p.productCode === body.productCode)) return send(res, 400, { title: "Bad Request", detail: "商品コードが重複しています" });
    const p = { productId: String(++seqP), stockControlDivision: "0", taxDivision: "1", cost: "0", ...body, updDateTime: now() };
    products.push(p);
    return send(res, 200, p);
  }
  if ((m = path.match(/^\/products\/(\d+)$/)) && req.method === "PATCH") {
    const p = products.find((x) => x.productId === m[1]);
    if (!p) return send(res, 404, { title: "Not Found" });
    Object.assign(p, body, { updDateTime: now() });
    return send(res, 200, p);
  }
  if (path === "/stock" && req.method === "GET") {
    const rows = [...stock].map(([k, v]) => { const [productId, storeId] = k.split("|"); return { productId, storeId, stockAmount: String(v), layawayStockAmount: "0", updDateTime: now() }; })
      .filter((r) => !q.get("store_id") || r.storeId === q.get("store_id"));
    return send(res, 200, page(rows, q).map((r) => pick(r, q)));
  }
  if ((m = path.match(/^\/stock\/(\d+)\/add$/)) && req.method === "POST") {
    if (!products.some((p) => p.productId === m[1])) return send(res, 404, { title: "Not Found" });
    if (!body.storeId || body.stockAmount === undefined || "memo" in body) return send(res, 400, { title: "Bad Request", detail: "storeId と stockAmount は必須。memo は stockHistory の中" });
    const k = `${m[1]}|${body.storeId}`;
    stock.set(k, (stock.get(k) ?? 0) + Number(body.stockAmount));
    return send(res, 200, { productId: m[1], storeId: body.storeId, stockAmount: String(stock.get(k)) });
  }
  if (path === "/transactions" && req.method === "GET") {
    const a = q.get("upd_date_time-from"), b = q.get("upd_date_time-to");
    if (!a && !q.get("transaction_date_time-from") && !q.get("sum_date-from")) return send(res, 400, { title: "Bad Request", detail: "期間の指定が必要です" });
    if (a && b && new Date(b) - new Date(a) > 31 * 86400e3) return send(res, 400, { title: "Bad Request", detail: "期間は31日以内" });
    const rows = transactions.filter((t) => inRange(t.updDateTime, a, b));
    if (q.get("with_details") !== "all") return send(res, 200, page(rows, q).map(({ details, ...t }) => pick(t, q)));
    if (Number(q.get("limit") || 100) > 100) return send(res, 400, { title: "Bad Request", detail: "with_details 指定時は limit 100 まで" });
    return send(res, 200, page(rows, q));
  }
  return send(res, 404, { title: "Not Found", detail: `${req.method} ${path}` });
}).listen(PORT, () => console.log(`スマレジ模擬サーバー: http://localhost:${PORT}`));
