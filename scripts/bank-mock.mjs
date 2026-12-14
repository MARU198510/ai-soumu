// GMOあおぞらネット銀行APIの模擬サーバー（実際の口座やキーがなくても銀行連携を試せます）
//   node scripts/bank-mock.mjs   … http://localhost:4020 で起動
//   .env に次を書くと AI総務がここにつながります
//     GMO_AOZORA_API_BASE=http://localhost:4020/corporation/v1
//     GMO_AOZORA_AUTH_BASE=http://localhost:4020/auth/v1
//     GMO_AOZORA_CLIENT_ID=test  GMO_AOZORA_CLIENT_SECRET=test   （または GMO_AOZORA_ACCESS_TOKEN=test）
//   試験用: POST /_mock/txn {type:"1"|"2", amount, remarks} で明細を追加
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_PORT || 4020);
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() + 9 * 3600e3 - n * 86400e3).toISOString().slice(0, 10);
let balance = 1_200_000;
const txns = [];
const add = (date, type, amount, remarks) => { balance += type === "1" ? amount : -amount; txns.push({ transactionDate: date, valueDate: date, transactionType: type, amount: String(amount), remarks, balance: String(balance), itemKey: String(txns.length + 1) }); };
add(daysAgo(12), "2", 165000, "ﾔﾁﾝ ｶ)ﾄｳｷﾖｳﾌﾄﾞｳｻﾝ");
add(daysAgo(9), "2", 8800, "ﾄｳｷﾖｳﾃﾞﾝﾘﾖｸ");
add(daysAgo(6), "2", 440, "ﾌﾘｺﾐﾃｽｳﾘﾖｳ");
add(daysAgo(3), "1", 3, "ﾘｿｸ");
const codes = new Map(), tokens = new Set(["test"]);

const send = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json;charset=UTF-8" }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((r) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => r(d)); });

createServer(async (req, res) => {
  const u = new URL(req.url, `http://localhost:${PORT}`);
  const p = u.pathname;
  console.log(req.method, p + u.search);
  if (p === "/auth/v1/authorization") {
    const code = Math.random().toString(36).slice(2);
    codes.set(code, true);
    const back = new URL(u.searchParams.get("redirect_uri"));
    back.searchParams.set("code", code);
    back.searchParams.set("state", u.searchParams.get("state") ?? "");
    res.writeHead(302, { Location: back.toString() });
    return res.end();
  }
  if (p === "/auth/v1/token" && req.method === "POST") {
    const b = new URLSearchParams(await readBody(req));
    if (b.get("grant_type") === "authorization_code" && !codes.delete(b.get("code"))) return send(res, 400, { error: "invalid_grant", error_description: "code が正しくありません" });
    const t = "tok_" + Math.random().toString(36).slice(2);
    tokens.add(t);
    return send(res, 200, { access_token: t, refresh_token: "ref_" + t, token_type: "Bearer", expires_in: 2592000, scope: "corporation:account" });
  }
  if (p === "/_mock/txn" && req.method === "POST") {
    const b = JSON.parse((await readBody(req)) || "{}");
    add(b.date ?? today(), String(b.type ?? "1"), Number(b.amount), b.remarks ?? "");
    return send(res, 200, { ok: true, balance });
  }
  if (!tokens.has(req.headers["x-access-token"])) return send(res, 401, { errorCode: "WG_ERR_002", errorMessage: "アクセストークンが無効です" });
  if (p === "/corporation/v1/accounts") return send(res, 200, { baseDate: today(), baseTime: "10:00:00+09:00", accounts: [{ accountId: "101011234567", branchCode: "101", branchName: "法人第一営業部", accountTypeCode: "01", accountTypeName: "普通預金", accountNumber: "1234567", accountName: "ｶ)ｴｰｱｲｿｳﾑ", currencyCode: "JPY" }], spAccounts: [] });
  if (p === "/corporation/v1/accounts/balances") return send(res, 200, { balances: [{ accountId: "101011234567", balance: String(balance), withdrawableAmount: String(balance), currencyCode: "JPY" }] });
  if (p === "/corporation/v1/accounts/transactions") {
    const from = u.searchParams.get("dateFrom") ?? "0000", to = u.searchParams.get("dateTo") ?? "9999";
    const rows = txns.filter((t) => t.transactionDate >= from && t.transactionDate <= to);
    const start = Number(u.searchParams.get("nextItemKey") || 0);
    const pageRows = rows.slice(start, start + 3);
    const hasNext = start + 3 < rows.length;
    return send(res, 200, { accountId: u.searchParams.get("accountId"), currencyCode: "JPY", dateFrom: from, dateTo: to, hasNext, nextItemKey: hasNext ? String(start + 3) : undefined, count: String(pageRows.length), transactions: pageRows });
  }
  send(res, 404, { errorMessage: "not found" });
}).listen(PORT, () => console.log(`GMOあおぞら 模擬サーバー: http://localhost:${PORT}`));
