/**
 * Stripe API の最小クライアント（オンライン決済）
 * キーは .env の STRIPE_SECRET_KEY にだけ書く。権限をしぼった「制限付きキー」（rk_ で始まる）を推奨。
 * AI総務から返金・振込の操作はしない。
 */
export const API_VERSION = "2026-09-30.endive";

export class PayError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}
export type PayConfig = { key: string; livemode: boolean; env: "本番" | "テスト" | "模擬"; base: string };

export function payConfig(): PayConfig | null {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return null;
  const override = process.env.STRIPE_API_BASE?.trim().replace(/\/$/, "");
  const livemode = /^(sk|rk)_live_/.test(key);
  return { key, livemode, env: override ? "模擬" : livemode ? "本番" : "テスト", base: override || "https://api.stripe.com" };
}

export type Params = { [k: string]: string | number | boolean | undefined | Params | (string | Params)[] };
/** Stripe の書き方（a[b][0]=c）に直す */
export function encode(p: Params, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") encode(v as Params, name, out);
    else out.append(name, String(v));
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class PayClient {
  constructor(private c: PayConfig, private fetchFn: typeof fetch = fetch) {}

  /** idem を付けた POST は、通信が切れてやり直しても二重に作られない */
  async request<T>(method: "GET" | "POST", path: string, params: Params = {}, idem?: string): Promise<T> {
    const body = encode(params);
    const url = `${this.c.base}/v1${path}${method === "GET" && body.size ? "?" + body : ""}`;
    const retry = method === "GET" || !!idem;
    for (let n = 0; ; n++) {
      let res: Response;
      try {
        res = await this.fetchFn(url, {
          method,
          headers: { Authorization: `Bearer ${this.c.key}`, "Stripe-Version": API_VERSION, ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), ...(idem ? { "Idempotency-Key": idem } : {}) },
          body: method === "POST" ? body.toString() : undefined,
          signal: AbortSignal.timeout(20_000),
          cache: "no-store",
        });
      } catch {
        if (retry && n < 2) { await sleep(500 * 2 ** n); continue; }
        throw new PayError("Stripe に接続できません。インターネットにつながっているか確認してください。");
      }
      if (retry && (res.status === 429 || res.status >= 500) && n < 3) { await sleep(500 * 2 ** n); continue; }
      const j = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
      if (res.ok && j) return j;
      const m = (j?.error?.message ?? "").replace(/\b(sk|rk)_(live|test)_\S+/g, "$1_$2_…").slice(0, 300);
      if (res.status === 401) throw new PayError("Stripe のキーが正しくありません。.env の STRIPE_SECRET_KEY を確認してください。", 401);
      if (res.status === 403) throw new PayError(`Stripe のキーに必要な権限がありません。制限付きキーの権限を確認してください。${m}`, 403);
      throw new PayError(`Stripe でエラーになりました（${res.status}）。${m}`, res.status);
    }
  }

  async all<T extends { id: string }>(path: string, params: Params = {}): Promise<T[]> {
    const out: T[] = [];
    for (;;) {
      const r = await this.request<{ data: T[]; has_more: boolean }>("GET", path, { ...params, limit: 100, starting_after: out.at(-1)?.id });
      out.push(...r.data);
      if (!r.has_more || !r.data.length) return out;
    }
  }
}

/* ── Stripe のデータの形（使う項目だけ） ── */
export type Charge = { id: string; object: "charge"; created: number; payment_intent: string | null; metadata?: Record<string, string>; payment_method_details?: { type?: string } | null };
export type Session = { id: string; status: "open" | "complete" | "expired"; payment_status: "paid" | "unpaid" | "no_payment_required"; created: number; payment_intent: null | { id: string; status: string; latest_charge: Charge | null } };
export type Payout = { id: string; object: "payout"; status: "paid" | "pending" | "in_transit" | "canceled" | "failed"; arrival_date: number };
export type Refund = { id: string; object: "refund"; payment_intent: string | null };
export type BalanceTxn = { id: string; type: string; amount: number; fee: number; net: number; currency: string; created: number; description?: string | null; fee_details: { type: string; amount: number }[]; source: null | string | Charge | Refund | Payout | { id: string; object: string } };
