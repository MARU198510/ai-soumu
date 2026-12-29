// Stripe API の模擬サーバー（アカウントやキーがなくてもオンライン決済を試せます）
//   node scripts/stripe-mock.mjs   … http://localhost:4030 で起動
//   .env に次を書くと AI総務がここにつながります
//     STRIPE_SECRET_KEY=rk_test_mock  STRIPE_API_BASE=http://localhost:4030
//   支払いリンクを開くと「カードで支払う」などのボタンが出ます。
//   試験用: POST /_mock/refund {link, amount} / /_mock/payout {arrival, status} / /_mock/payout_fail / /_mock/other {amount} / /_mock/konbini {link, result:"paid"|"expired"}
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_PORT || 4030);
const BASE = `http://localhost:${PORT}`;
const links = new Map(), sessions = [], txns = [], payouts = new Map(), idem = new Map();
let seq = 0;
const id = (p) => `${p}_${Date.now().toString(36)}${(++seq).toString(36)}`;
const now = () => Math.floor(Date.now() / 1000);
const feeOf = (amount, m) => { const f = Math.round(amount * (m === "paypay" ? 0.0398 : 0.036)); const t = Math.round(f * 0.1); return { fee: f + t, fee_details: [{ type: "stripe_fee", amount: f, currency: "jpy" }, { type: "tax", amount: t, currency: "jpy" }] }; };
const addTxn = (type, amount, source, fee = { fee: 0, fee_details: [] }, description = null) => { const t = { id: id("txn"), object: "balance_transaction", type, amount, ...fee, net: amount - fee.fee, currency: "jpy", created: now(), description, source }; txns.unshift(t); return t; };
const send = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
const html = (res, body) => { res.writeHead(200, { "Content-Type": "text/html;charset=UTF-8" }); res.end(`<!doctype html><meta name=viewport content="width=device-width"><body style="font:16px sans-serif;max-width:420px;margin:40px auto;padding:0 16px">${body}`); };
const err = (res, code, message) => send(res, code, { error: { message, type: "invalid_request_error" } });
const readBody = (req) => new Promise((r) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => r(d)); });

function charge(s, m) {
  const ch = { id: id("ch"), object: "charge", created: now(), amount: s.link.amount, payment_intent: s.payment_intent.id, metadata: s.link.metadata, payment_method_details: { type: m } };
  s.payment_intent.status = "succeeded"; s.payment_intent.latest_charge = ch; s.payment_status = "paid"; s.status = "complete";
  addTxn(m === "card" ? "charge" : "payment", s.link.amount, ch, feeOf(s.link.amount, m));
}
const view = ({ link, ...s }) => s;

createServer(async (req, res) => {
  const u = new URL(req.url, BASE), p = u.pathname, raw = await readBody(req);
  if (p.startsWith("/pay/")) {
    const l = links.get(p.split("/")[2]);
    if (!l) return html(res, "<h1>見つかりません</h1>");
    if (req.method === "POST") {
      const m = new URLSearchParams(raw).get("m");
      if (!l.active) return html(res, "<h1>受付は終了しました</h1>");
      const s = { id: id("cs"), object: "checkout.session", status: "open", payment_status: "unpaid", payment_link: l.id, created: now(), payment_intent: { id: id("pi"), status: "requires_action", latest_charge: null }, link: l };
      sessions.unshift(s);
      l.active = false; // 1回だけ
      if (m === "konbini") s.status = "complete"; else charge(s, m);
      return html(res, m === "konbini" ? "<h1>コンビニでお支払いください</h1><p>番号 123456</p>" : `<h1>お支払いが完了しました</h1><p>${l.thanks}</p>`);
    }
    return html(res, l.active ? `<h1>${l.name.replace(/</g, "&lt;")}</h1><p style="font-size:28px"><b>¥${l.amount.toLocaleString()}</b></p><form method=post>${l.methods.map((m) => `<p><button name=m value=${m} style="font-size:18px;padding:12px 20px">${m} で支払う</button></p>`).join("")}</form><p>（模擬の支払い画面です）</p>` : "<h1>受付は終了しました</h1>");
  }
  if (p.startsWith("/_mock/")) {
    const b = JSON.parse(raw || "{}");
    const s = sessions.find((x) => x.payment_link === b.link);
    if (p === "/_mock/refund") { const pi = s.payment_intent; addTxn(pi.latest_charge.payment_method_details.type === "card" ? "refund" : "payment_refund", -b.amount, { id: id("re"), object: "refund", payment_intent: pi.id }); }
    else if (p === "/_mock/konbini") { if (b.result === "paid") charge(s, "konbini"); else s.payment_intent.status = "requires_payment_method"; }
    else if (p === "/_mock/other") addTxn("charge", b.amount, { id: id("ch"), object: "charge", created: now(), payment_intent: id("pi"), metadata: {}, payment_method_details: { type: "card" } }, feeOf(b.amount, "card"));
    else if (p === "/_mock/dispute") addTxn("adjustment", -b.amount, { id: id("dp"), object: "dispute" }, { fee: 0, fee_details: [] }, "Chargeback withdrawal");
    else if (p === "/_mock/payout") { const po = { id: id("po"), object: "payout", status: b.status ?? "paid", arrival_date: b.arrival ?? now() }; payouts.set(po.id, po); po.amount = b.amount ?? txns.reduce((a, t) => a + t.net, 0); addTxn("payout", -po.amount, po); return send(res, 200, po); }
    else if (p === "/_mock/payout_status") payouts.get(b.id).status = b.status;
    else if (p === "/_mock/payout_fail") { const po = payouts.get(b.id); po.status = "failed"; addTxn("payout_failure", po.amount, po); }
    else return err(res, 404, "not found");
    return send(res, 200, { ok: true });
  }
  console.log(req.method, p + u.search, raw);
  if (!/^Bearer (rk|sk)_/.test(req.headers.authorization ?? "")) return err(res, 401, "Invalid API Key provided");
  const f = new URLSearchParams(raw);
  const page = (rows) => { const after = u.searchParams.get("starting_after"), i = after ? rows.findIndex((x) => x.id === after) + 1 : 0, n = Number(u.searchParams.get("limit") || 10); return send(res, 200, { object: "list", data: rows.slice(i, i + n), has_more: rows.length > i + n }); };
  let m;
  if (p === "/v1/balance") return send(res, 200, { object: "balance", available: [{ amount: txns.reduce((a, t) => a + t.net, 0), currency: "jpy" }], pending: [] });
  if (p === "/v1/payment_links" && req.method === "POST") {
    const k = req.headers["idempotency-key"];
    if (idem.has(k)) return send(res, 200, idem.get(k));
    const l = { id: id("plink"), object: "payment_link", active: true, amount: Number(f.get("line_items[0][price_data][unit_amount]")), name: f.get("line_items[0][price_data][product_data][name]"), metadata: { ai_soumu_payment: f.get("payment_intent_data[metadata][ai_soumu_payment]") }, thanks: f.get("after_completion[hosted_confirmation][custom_message]"), methods: [...f].filter(([x]) => x.startsWith("payment_method_types")).map(([, v]) => v) };
    l.url = `${BASE}/pay/${l.id}`;
    links.set(l.id, l); idem.set(k, l);
    return send(res, 200, l);
  }
  if ((m = p.match(/^\/v1\/payment_links\/(\w+)$/)) && req.method === "POST") { const l = links.get(m[1]); if (!l) return err(res, 404, "No such payment_link"); if (f.has("active")) l.active = f.get("active") === "true"; return send(res, 200, l); }
  if ((m = p.match(/^\/v1\/checkout\/sessions\/(\w+)\/expire$/))) { const s = sessions.find((x) => x.id === m[1]); if (s?.status !== "open") return err(res, 400, "Only Checkout Sessions with a status in [\"open\"] can be expired."); s.status = "expired"; return send(res, 200, view(s)); }
  if (p === "/v1/checkout/sessions") return page(sessions.filter((s) => (!u.searchParams.get("payment_link") || s.payment_link === u.searchParams.get("payment_link")) && (!u.searchParams.get("status") || s.status === u.searchParams.get("status"))).map(view));
  if (p === "/v1/balance_transactions") return page(txns.filter((t) => t.created >= Number(u.searchParams.get("created[gte]") || 0)));
  if (p === "/v1/payouts") return page([...payouts.values()]);
  if ((m = p.match(/^\/v1\/payouts\/(\w+)$/))) return payouts.has(m[1]) ? send(res, 200, payouts.get(m[1])) : err(res, 404, "No such payout");
  return err(res, 404, "Unrecognized request URL");
}).listen(PORT, () => console.log(`Stripe 模擬サーバー: ${BASE}`));
