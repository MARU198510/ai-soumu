import "server-only";
import { db } from "../db";
import { OpError } from "../errors";
import { importTxns } from "./ops";
import type { ParsedTxn } from "./parse";

/**
 * GMOあおぞらネット銀行 API（口座の残高・入出金明細の参照だけ。振込はしない）
 *   本番:   https://api.gmo-aozora.com/ganb/api/corporation/v1  （認可 https://api.gmo-aozora.com/ganb/api/auth/v1）
 *   sunabar（無料の試し環境）: https://api.sunabar.gmo-aozora.com/corporation/v1 （アクセストークンは sunabar の画面で発行）
 * キーは .env にだけ書く。
 *   GMO_AOZORA_ACCESS_TOKEN … sunabar などで発行されたトークンをそのまま使う場合
 *   GMO_AOZORA_CLIENT_ID / GMO_AOZORA_CLIENT_SECRET … 本番の自社利用（OAuth2 の認可コード）
 */

export type GmoConfig = { mode: "token" | "oauth"; env: string; apiBase: string; authBase: string; clientId?: string; clientSecret?: string; token?: string; redirectUri: string; scope: string };

export function gmoConfig(): GmoConfig | null {
  const token = process.env.GMO_AOZORA_ACCESS_TOKEN?.trim();
  const clientId = process.env.GMO_AOZORA_CLIENT_ID?.trim();
  const clientSecret = process.env.GMO_AOZORA_CLIENT_SECRET?.trim();
  if (!token && !(clientId && clientSecret)) return null;
  const personal = process.env.GMO_AOZORA_ACCOUNT_KIND?.trim() === "personal"; // 個人事業主の口座
  const kind = personal ? "personal" : "corporation";
  const sunabar = (process.env.GMO_AOZORA_ENV?.trim() || (token && !clientId ? "sunabar" : "production")) === "sunabar";
  const apiBase = process.env.GMO_AOZORA_API_BASE?.trim() || (sunabar ? `https://api.sunabar.gmo-aozora.com/${kind}/v1` : `https://api.gmo-aozora.com/ganb/api/${kind}/v1`);
  const authBase = process.env.GMO_AOZORA_AUTH_BASE?.trim() || "https://api.gmo-aozora.com/ganb/api/auth/v1";
  const app = (process.env.APP_URL?.trim() || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, "");
  return {
    mode: token ? "token" : "oauth",
    env: process.env.GMO_AOZORA_API_BASE ? "模擬" : sunabar ? "sunabar（試し環境）" : "本番",
    apiBase, authBase, clientId, clientSecret, token,
    redirectUri: `${app}/api/bank/gmo/callback`,
    scope: `${kind}:account`,
  };
}

const ERR: Record<number, string> = { 401: "銀行の認可が切れています。「銀行と接続する」からもう一度許可してください", 403: "この操作は許可されていません（スコープを確認してください）", 429: "銀行APIの回数制限に達しました。しばらくしてからやり直してください" };

async function tokenRequest(cfg: GmoConfig, body: Record<string, string>) {
  const res = await fetch(`${cfg.authBase}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64")}` },
    body: new URLSearchParams({ ...body, client_id: cfg.clientId!, client_secret: cfg.clientSecret! }),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string; errorMessage?: string };
  if (!res.ok || !j.access_token) throw new OpError(`銀行の認可に失敗しました：${j.error_description ?? j.errorMessage ?? res.status}`);
  return { accessToken: j.access_token, refreshToken: j.refresh_token ?? null, expiresAt: j.expires_in ? new Date(Date.now() + j.expires_in * 1000) : null };
}

export function authorizeUrl(cfg: GmoConfig, state: string) {
  const u = new URL(`${cfg.authBase}/authorization`);
  u.search = new URLSearchParams({ client_id: cfg.clientId!, redirect_uri: cfg.redirectUri, response_type: "code", scope: cfg.scope, state }).toString();
  return u.toString();
}

export async function exchangeCode(cid: string, code: string) {
  const cfg = gmoConfig();
  if (!cfg || cfg.mode !== "oauth") throw new OpError("GMOあおぞらネット銀行のキーが設定されていません");
  const t = await tokenRequest(cfg, { grant_type: "authorization_code", code, redirect_uri: cfg.redirectUri });
  await db.bankApiLink.upsert({ where: { companyId: cid }, create: { companyId: cid, ...t }, update: { ...t, lastError: null } });
}

async function accessToken(cid: string, cfg: GmoConfig) {
  if (cfg.mode === "token") return cfg.token!;
  const link = await db.bankApiLink.findUnique({ where: { companyId: cid } });
  if (!link) throw new OpError("まだ銀行と接続していません。「銀行と接続する」を押して、銀行の画面で許可してください");
  if (link.expiresAt && link.expiresAt.getTime() < Date.now() + 60_000) {
    if (!link.refreshToken) throw new OpError(ERR[401]);
    const t = await tokenRequest(cfg, { grant_type: "refresh_token", refresh_token: link.refreshToken });
    await db.bankApiLink.update({ where: { companyId: cid }, data: { ...t, refreshToken: t.refreshToken ?? link.refreshToken } });
    return t.accessToken;
  }
  return link.accessToken;
}

async function api<T>(cfg: GmoConfig, token: string, path: string, q: Record<string, string> = {}): Promise<T> {
  const u = new URL(cfg.apiBase + path);
  for (const [k, v] of Object.entries(q)) if (v) u.searchParams.set(k, v);
  const res = await fetch(u, { headers: { "x-access-token": token, Accept: "application/json;charset=UTF-8" }, cache: "no-store" });
  const j = (await res.json().catch(() => ({}))) as T & { errorMessage?: string; errorCode?: string };
  if (!res.ok) throw new OpError(ERR[res.status] ?? `銀行APIでエラーになりました（${res.status}${j.errorMessage ? `：${j.errorMessage}` : ""}）`);
  return j;
}

type GAccount = { accountId: string; branchName?: string; accountTypeName?: string; accountTypeCode?: string; accountNumber?: string; accountName?: string; currencyCode?: string };
type GTxn = { transactionDate: string; valueDate?: string; transactionType: string; amount: string | number; remarks?: string; balance?: string | number; itemKey?: string };

const ymd = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
const jstDate = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00+09:00`);

/** 口座・残高・入出金明細を取り込む */
export async function syncGmo(cid: string) {
  const cfg = gmoConfig();
  if (!cfg) throw new OpError("GMOあおぞらネット銀行のキーが設定されていません");
  const token = await accessToken(cid, cfg);
  let added = 0;
  try {
    const { accounts = [] } = await api<{ accounts?: GAccount[] }>(cfg, token, "/accounts");
    const { balances = [] } = await api<{ balances?: { accountId: string; balance: string | number }[] }>(cfg, token, "/accounts/balances");
    for (const a of accounts.filter((x) => !x.currencyCode || x.currencyCode === "JPY")) {
      const acc = await db.bankAccount.upsert({
        where: { companyId_provider_externalId: { companyId: cid, provider: "gmo", externalId: a.accountId } },
        create: { companyId: cid, provider: "gmo", externalId: a.accountId, name: `GMOあおぞら ${a.accountTypeName ?? ""}${a.accountNumber ? ` ${a.accountNumber}` : ""}`.trim(), bankName: "GMOあおぞらネット銀行", branchName: a.branchName, kind: a.accountTypeName, number: a.accountNumber },
        update: {},
      });
      const from = acc.syncedTo ? new Date(acc.syncedTo.getTime() - 7 * 86400_000) : new Date(Date.now() - 90 * 86400_000);
      const to = new Date();
      const txns: ParsedTxn[] = [];
      const seen = new Map<string, number>();
      let next = "";
      for (let page = 0; page < 50; page++) {
        const r = await api<{ transactions?: GTxn[]; hasNext?: boolean; nextItemKey?: string }>(cfg, token, "/accounts/transactions", { accountId: a.accountId, dateFrom: ymd(from), dateTo: ymd(to), nextItemKey: next });
        for (const t of r.transactions ?? []) {
          const amt = Math.round(Number(t.amount));
          if (!amt) continue;
          const amount = t.transactionType === "2" ? -Math.abs(amt) : Math.abs(amt);
          const balance = t.balance !== undefined && t.balance !== "" ? Math.round(Number(t.balance)) : null;
          const description = (t.remarks ?? "").trim() || "（摘要なし）";
          const base = `g|${t.transactionDate.slice(0, 10)}|${amount}|${description}|${balance ?? ""}`;
          const n = seen.get(base) ?? 0;
          seen.set(base, n + 1);
          txns.push({ date: jstDate(t.transactionDate), amount, description, balance, key: `${base}|${n}` });
        }
        if (!r.hasNext || !r.nextItemKey) break;
        next = r.nextItemKey;
      }
      const bal = balances.find((b) => b.accountId === a.accountId);
      const res = await importTxns(cid, acc.id, txns, { balance: bal ? Math.round(Number(bal.balance)) : null, at: new Date() });
      await db.bankAccount.update({ where: { id: acc.id }, data: { syncedTo: to } });
      added += res.added;
    }
    await db.bankApiLink.upsert({ where: { companyId: cid }, create: { companyId: cid, accessToken: cfg.mode === "token" ? "(.envのトークン)" : token, lastSyncAt: new Date() }, update: { lastSyncAt: new Date(), lastError: null } });
    return { accounts: accounts.length, added };
  } catch (e) {
    await db.bankApiLink.updateMany({ where: { companyId: cid }, data: { lastError: (e as Error).message.slice(0, 300) } });
    throw e;
  }
}

export async function gmoCompanies() {
  const cfg = gmoConfig();
  if (!cfg) return [];
  if (cfg.mode === "oauth") return (await db.bankApiLink.findMany({ select: { companyId: true } })).map((l) => l.companyId);
  return (await db.bankAccount.findMany({ where: { provider: "gmo" }, distinct: ["companyId"], select: { companyId: true } })).map((a) => a.companyId);
}
