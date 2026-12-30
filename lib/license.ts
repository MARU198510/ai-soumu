import { createHash } from "node:crypto";
import { cache } from "react";
import { headers } from "next/headers";
import { db, type Tx } from "./db";
import { jstParts, ym as toYm, ymd } from "./format";
import { featureOf, gate, judge, type License } from "./license-rules";
import { compareVersion, readLicense } from "./license-token";
import { APP_VERSION } from "./version";

/** .env の設定。LICENSE_KEY がなければライセンスなし（制限なし）で動く */
export function licenseConfig() {
  const key = process.env.LICENSE_KEY?.trim();
  if (!key) return null;
  const url = process.env.LICENSE_HOST_URL?.trim().replace(/\/+$/, "") ?? "";
  // キーを平文で送らないよう https だけ。このPCの中で試すときは http も使える
  const host = /^https:\/\//.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url) ? url : "";
  return { key, publicKey: process.env.LICENSE_PUBLIC_KEY?.trim() ?? "", host };
}

const state = cache(() => db.licenseState.findUnique({ where: { id: "main" } }));

export const getLicense = cache(async (): Promise<License> => {
  const c = licenseConfig();
  if (!c) return { state: "none", reason: "", data: null };
  return judge(readLicense(c.key, c.publicKey), readLicense((await state())?.key, c.publicKey), Date.now());
});

/** いまの画面・操作を止める理由（なければ null）。lib/auth.ts の requireUser から毎回呼ぶ */
export async function licenseGate() {
  const l = await getLicense();
  if (l.state === "none") return null;
  const h = await headers();
  return gate(l, h.get("x-soumu-path") ?? "", h.get("x-soumu-method") ?? "GET");
}

export async function featureAllowed(feature: string) {
  const l = await getLicense();
  return l.state === "none" || (l.state === "ok" && l.data!.features.includes(feature));
}

export function hiddenMenus(l: License, hrefs: string[]) {
  if (l.state !== "ok") return l.state === "none" ? ["/license"] : [];
  return hrefs.filter((h) => { const f = featureOf(h); return f && !l.data!.features.includes(f); });
}

const LIMIT_TEXT = { admins: (n: number) => `会社アカウントは${n}名`, employees: (n: number) => `従業員は${n}名`, warehouses: (n: number) => `倉庫・店舗は${n}か所` };
/** 人数・倉庫の上限に達していれば、その説明を返す */
export async function limitProblem(kind: keyof typeof LIMIT_TEXT, tx: Tx = db) {
  const max = (await getLicense()).data?.limits[kind];
  if (max == null) return null;
  const n = kind === "admins" ? await tx.user.count({ where: { role: "ADMIN", active: true } }) : kind === "employees" ? await tx.employee.count({ where: { active: true } }) : await tx.warehouse.count();
  return n >= max ? `ご契約のプランでは${LIMIT_TEXT[kind](max)}までです` : null;
}

export async function aiCount() {
  return (await db.aiUsage.aggregate({ _sum: { count: true }, where: { ym: toYm(new Date()) } }))._sum.count ?? 0;
}
export async function aiLimitProblem() {
  const d = (await getLicense()).data;
  return d && (await aiCount()) >= d.limits.ai ? `今月のAIの利用回数（${d.limits.ai}回）に達しました。来月からまた使えます` : null;
}
export async function countAi(companyId: string) {
  const ym = toYm(new Date());
  await db.aiUsage.upsert({ where: { companyId_ym: { companyId, ym } }, create: { companyId, ym, count: 1 }, update: { count: { increment: 1 } } });
}

export type Latest = { version: string; notes: string; required: boolean; size: number; sha256: string };
export type HostNotice = { id: string; title: string; body: string; important: boolean; date: string };
export type Contact = { name: string; email: string; phone: string };

/** 運営に送る利用状況。件数だけで、取引・個人の情報は含めない */
export async function usageCounts() {
  const p = jstParts(new Date()), from = new Date(`${p.y}-${String(p.m).padStart(2, "0")}-01T00:00:00+09:00`);
  const [admins, employees, warehouses, customers, invoices, posSales, aiCalls] = await Promise.all([
    db.user.count({ where: { role: "ADMIN", active: true } }), db.employee.count({ where: { active: true } }), db.warehouse.count(), db.customer.count(),
    db.invoice.count({ where: { issueDate: { gte: from }, status: { in: ["ISSUED", "PARTIAL", "PAID"] } } }), db.posSale.count({ where: { soldAt: { gte: from }, voided: false } }), aiCount(),
  ]);
  return { admins, employees, warehouses, customers, invoices, posSales, aiCalls };
}

/** 通信に使うキー（新しいほう） */
async function currentKey(c: NonNullable<ReturnType<typeof licenseConfig>>) {
  const s = await db.licenseState.findUnique({ where: { id: "main" } });
  const a = readLicense(c.key, c.publicKey), b = readLicense(s?.key, c.publicKey);
  return a && b && a.id === b.id && b.iat > a.iat ? s!.key! : c.key;
}

/** 運営の管理システムに確認する。失敗しても、手元のキーの期限までは使い続けられる */
export async function checkLicense(): Promise<{ ok: boolean; message: string }> {
  const c = licenseConfig();
  if (!c?.host) return { ok: false, message: "確認先（LICENSE_HOST_URL）が設定されていません" };
  const save = (data: object) => db.licenseState.upsert({ where: { id: "main" }, create: { id: "main", ...data }, update: data });
  try {
    const res = await fetch(`${c.host}/api/v1/checkin`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: await currentKey(c), version: APP_VERSION, usage: await usageCounts() }), signal: AbortSignal.timeout(15_000), cache: "no-store" });
    const b = (await res.json().catch(() => null)) as { key?: string; error?: string; latest?: Latest | null; notices?: HostNotice[]; contact?: Contact } | null;
    if (!res.ok || !b?.key || !readLicense(b.key, c.publicKey)) throw new Error(res.status === 403 && b?.error ? b.error : `運営のシステムから正しい返事がありませんでした（${res.status}）`);
    await save({ key: b.key, checkedAt: new Date(), lastError: null, latest: b.latest ?? {}, notices: b.notices ?? [], contact: b.contact ?? {} });
    return { ok: true, message: "契約の内容を確認しました" };
  } catch (e) {
    const m = e instanceof TypeError || (e as Error).name === "TimeoutError" ? "運営のシステムにつながりませんでした" : (e as Error).message;
    await save({ lastError: m }).catch(() => {});
    console.warn(`[ライセンス] ${m}`);
    return { ok: false, message: m };
  }
}

/** 新しい版のZIPを受け取り、こわれていないか確かめる */
export async function downloadLatest() {
  const c = licenseConfig();
  if (!c?.host) throw new Error("確認先（LICENSE_HOST_URL）が設定されていません");
  const res = await fetch(`${c.host}/api/v1/download`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: await currentKey(c) }), signal: AbortSignal.timeout(60_000), cache: "no-store" });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "ダウンロードできませんでした");
  const file = Buffer.from(await res.arrayBuffer());
  if (createHash("sha256").update(file).digest("hex") !== res.headers.get("x-sha256")) throw new Error("ファイルがこわれています。もう一度お試しください");
  return file;
}

export async function hostInfo() {
  const s = await state(), l = (s?.latest ?? null) as Latest | null;
  return {
    checkedAt: s?.checkedAt ?? null, lastError: s?.lastError ?? null, contact: (s?.contact ?? null) as Contact | null,
    notices: ((s?.notices ?? []) as HostNotice[]),
    update: l?.version && compareVersion(l.version, APP_VERSION) > 0 ? l : null,
  };
}

/** 全画面の上に出す知らせ */
export async function licenseBanner(): Promise<{ tone: "ng" | "warn"; text: string } | null> {
  const l = await getLicense();
  if (l.state === "none") return null;
  if (l.state !== "ok") return { tone: "ng", text: `${l.reason}。データを見る・印刷する・書き出すことはできます。` };
  if (l.data!.exp - Date.now() < 14 * 86400000) return { tone: "warn", text: `${l.data!.status === "trial" ? "お試し" : "ライセンス"}は ${ymd(new Date(l.data!.exp - 1))} までです。` };
  const u = (await hostInfo()).update;
  return u?.required ? { tone: "warn", text: `重要な更新（${u.version}）があります。` } : null;
}
