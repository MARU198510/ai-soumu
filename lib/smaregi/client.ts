/**
 * スマレジ・プラットフォームAPI の最小クライアント
 *   認証: OAuth2 client_credentials（AppAccessToken）
 *   本番:        https://id.smaregi.jp/app/{契約ID}/token , https://api.smaregi.jp/{契約ID}/pos
 *   サンドボックス: https://id.smaregi.dev/app/{契約ID}/token , https://api.smaregi.dev/{契約ID}/pos
 * キーは .env にだけ書く（SMAREGI_CONTRACT_ID / SMAREGI_CLIENT_ID / SMAREGI_CLIENT_SECRET）。
 */

export const SCOPES = [
  "pos.stores:read",
  "pos.products:read",
  "pos.products:write",
  "pos.stock:read",
  "pos.stock:write",
  "pos.transactions:read",
];

export class SmaregiError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

export type SmaregiConfig = { contractId: string; clientId: string; clientSecret: string; env: "本番" | "サンドボックス" | "模擬"; idBase: string; apiBase: string };

export function smaregiConfig(): SmaregiConfig | null {
  const contractId = process.env.SMAREGI_CONTRACT_ID?.trim();
  const clientId = process.env.SMAREGI_CLIENT_ID?.trim();
  const clientSecret = process.env.SMAREGI_CLIENT_SECRET?.trim();
  if (!contractId || !clientId || !clientSecret) return null;
  // 試験用：模擬サーバー（scripts/smaregi-mock.mjs）などに向ける
  const override = process.env.SMAREGI_BASE_URL?.trim().replace(/\/$/, "");
  if (override) return { contractId, clientId, clientSecret, env: "模擬", idBase: override + "/id", apiBase: override + "/api" };
  const sandbox = process.env.SMAREGI_ENV === "sandbox" || (!process.env.SMAREGI_ENV && contractId.startsWith("sb_"));
  const host = sandbox ? "smaregi.dev" : "smaregi.jp";
  return { contractId, clientId, clientSecret, env: sandbox ? "サンドボックス" : "本番", idBase: `https://id.${host}`, apiBase: `https://api.${host}` };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tokenCache = new Map<string, { token: string; until: number }>();

export class SmaregiClient {
  constructor(private c: SmaregiConfig, private fetchFn: typeof fetch = fetch) {}

  private async token(force = false) {
    const key = `${this.c.idBase}|${this.c.contractId}|${this.c.clientId}`;
    const hit = tokenCache.get(key);
    if (!force && hit && hit.until > Date.now()) return hit.token;
    const res = await this.fetchFn(`${this.c.idBase}/app/${encodeURIComponent(this.c.contractId)}/token`, {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${this.c.clientId}:${this.c.clientSecret}`).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ grant_type: "client_credentials", scope: SCOPES.join(" ") }),
    });
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      if (res.status === 400 || res.status === 401)
        throw new SmaregiError(`スマレジに接続できません（認証エラー ${res.status}）。.env の契約ID・クライアントID・クライアントシークレットと、アプリの権限（スコープ）を確認してください。${short(t)}`, res.status);
      throw new SmaregiError(`スマレジの認証に失敗しました（${res.status}）${short(t)}`, res.status);
    }
    const j = (await res.json()) as { access_token: string; expires_in?: number };
    tokenCache.set(key, { token: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 60) * 1000 });
    return j.access_token;
  }

  async request<T = unknown>(method: string, path: string, opts: { query?: Record<string, string | number | undefined>; body?: unknown } = {}): Promise<T> {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== "") q.set(k, String(v));
    const url = `${this.c.apiBase}/${encodeURIComponent(this.c.contractId)}/pos${path}${q.size ? "?" + q : ""}`;
    let retried401 = false;
    for (let attempt = 0; ; attempt++) {
      const res = await this.fetchFn(url, {
        method,
        headers: { Authorization: `Bearer ${await this.token(retried401)}`, "Content-Type": "application/json", Accept: "application/json" },
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      });
      if (res.status === 401 && !retried401) { retried401 = true; continue; }
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        const ra = Number(res.headers.get("Retry-After"));
        await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 500 * 2 ** attempt);
        continue;
      }
      const text = await res.text();
      if (!res.ok) throw new SmaregiError(`スマレジAPIエラー ${method} ${path}（${res.status}）${short(text)}`, res.status);
      return (text ? JSON.parse(text) : null) as T;
    }
  }

  /** limit/page で全件取得 */
  async all<T>(path: string, query: Record<string, string | number | undefined> = {}, limit = 1000): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page < 1000; page++) {
      const rows = await this.request<T[]>("GET", path, { query: { ...query, limit, page } });
      out.push(...(rows ?? []));
      if (!rows || rows.length < limit) break;
    }
    return out;
  }
}

function short(t: string) {
  if (!t) return "";
  try {
    const j = JSON.parse(t) as { title?: string; detail?: string; message?: string };
    const m = [j.title, j.detail, j.message].filter(Boolean).join(" ");
    if (m) return `：${m.slice(0, 200)}`;
  } catch {}
  return `：${t.slice(0, 200)}`;
}

/* ── スマレジのデータの形（必要な項目だけ。金額・IDは文字列で届く） ── */
export type SmStore = { storeId: string; storeCode?: string; storeName: string };
export type SmCategory = { categoryId: string; categoryName: string };
export type SmProduct = { productId: string; productCode?: string | null; productName: string; price?: string; cost?: string | null; taxDivision?: string; stockControlDivision?: string; reduceTaxId?: string | number | null; categoryId?: string };
export type SmStock = { storeId: string; productId: string; stockAmount: string };
export type SmDetail = { transactionDetailId?: string; productId?: string | null; productCode?: string | null; productName?: string | null; price?: string | null; salesPrice?: string | null; quantity?: string | null; cost?: string | null; taxRate?: string | null; taxDivision?: string | null };
export type SmTransaction = {
  transactionHeadId: string;
  transactionDateTime: string;
  transactionHeadDivision?: string;
  cancelDivision?: string;
  disposeDivision?: string;
  returnSales?: string;
  updDateTime?: string;
  storeId: string;
  terminalTranId?: string;
  staffName?: string | null;
  total: string;
  taxInclude?: string | null;
  taxExclude?: string | null;
  cashTotal?: string | null;
  creditTotal?: string | null;
  deposit?: string | null;
  change?: string | null;
  details?: SmDetail[];
};
