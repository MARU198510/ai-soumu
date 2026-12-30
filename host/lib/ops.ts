import { Prisma } from "@prisma/client";
import { db } from "./db";
import { MAX_YEN, OpError } from "./errors";
import { addDays } from "./format";
import { billLines, billsIn, billTotals, buildPayload, dueDate, effective, periodTitle } from "./contract";
import { signLicense } from "./license-sign";
import { compareVersion, readLicense } from "./license-token";
import { getSetting } from "./setting";

export const withContract = { plan: true, options: { include: { option: true } } } satisfies Prisma.TenantInclude;

/** ライセンスキーを発行する。invalidateOld なら、前のキーでの通信を止める */
export async function issueLicense(tenantId: string, until: Date, invalidateOld: boolean) {
  const st = await getSetting();
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Tenant" WHERE "id" = ${tenantId} FOR UPDATE`;
    const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: withContract });
    const e = effective(t);
    if (e !== "TRIAL" && e !== "ACTIVE") throw new OpError("お試し中か契約中の企業にだけ発行できます");
    if (until <= new Date()) throw new OpError("有効期限は明日以降にしてください");
    const licVersion = invalidateOld || t.licVersion === 0 ? t.licVersion + 1 : t.licVersion;
    const p = buildPayload({ ...t, licVersion }, until, st);
    return tx.tenant.update({ where: { id: t.id }, data: { licVersion, licKey: signLicense(p, st.privateKey), licIssuedAt: new Date(p.iat), licExpiresAt: new Date(p.exp) } });
  });
}

export type UsageInput = { admins: number; employees: number; warehouses: number; customers: number; invoices: number; posSales: number; aiCalls: number };

/** キーを確かめて契約企業を返す。使えないキーなら null */
export async function tenantByKey(key: string) {
  const st = await getSetting();
  const p = readLicense(key, st.publicKey);
  if (!p) return null;
  const t = await db.tenant.findUnique({ where: { id: p.id }, include: withContract });
  return t && t.licVersion === p.ver ? { t, st } : null;
}

export async function latestRelease() {
  const list = await db.release.findMany({ where: { publishedAt: { not: null } }, omit: { file: true } });
  return list.sort((a, b) => compareVersion(b.version, a.version))[0] ?? null;
}

/** お客さまのAI総務からの定期連絡：利用状況を記録し、最新のライセンス・版・お知らせを返す */
export async function checkin(key: string, version: string, usage: UsageInput, today: string) {
  const r = await tenantByKey(key);
  if (!r) return null;
  const { t, st } = r, now = new Date();
  await db.usage.upsert({ where: { tenantId_date: { tenantId: t.id, date: today } }, create: { tenantId: t.id, date: today, ...usage }, update: usage });
  await db.tenant.update({ where: { id: t.id }, data: { lastSeenAt: now, appVersion: version } });
  const rel = await latestRelease();
  const notices = await db.notice.findMany({
    where: { from: { lte: now }, AND: [{ OR: [{ to: null }, { to: { gt: addDays(now, -1) } }] }, { OR: [{ tenantId: t.id }, { tenantId: null, planId: t.planId }, { tenantId: null, planId: null }] }] },
    orderBy: [{ important: "desc" }, { from: "desc" }], take: 10,
  });
  return {
    key: signLicense(buildPayload(t, addDays(now, st.graceDays), st, now), st.privateKey),
    latest: rel && { version: rel.version, notes: rel.notes, required: rel.required, size: rel.fileSize, sha256: rel.sha256 },
    notices: notices.map((n) => ({ id: n.id, title: n.title, body: n.body, important: n.important, date: n.from.toISOString() })),
    contact: { name: st.companyName, email: st.email, phone: st.phone },
  };
}

/** 請求書の一覧と CSV の絞り込み。無効にした請求書は period が空なので、内容（◯年◯月分）で探す */
export function billWhere(ym: string, f: string, today: Date): Prisma.BillWhereInput {
  const title = (c: "MONTHLY" | "YEARLY") => billTitle(c, ym);
  return {
    ...(ym ? { OR: [{ period: ym }, { status: "VOID", title: { in: [title("MONTHLY"), title("YEARLY")] } }] } : {}),
    ...(f === "OVERDUE" ? { status: "ISSUED", dueDate: { lt: today } } : f === "DRAFT" || f === "ISSUED" || f === "PAID" || f === "VOID" ? { status: f } : {}),
  };
}
const billTitle = (cycle: "MONTHLY" | "YEARLY", ym: string) => `AI総務 利用料 ${periodTitle(cycle, ym)}`;

/** 指定した月分の請求書（下書き）をまとめて作る。作成済みの分は飛ばす */
export async function generateBills(ym: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) throw new OpError("月を選んでください");
  await getSetting();
  return db.$transaction(async (tx) => {
    // 番号の採番と、2度押しでの重複を防ぐため、設定の行をロックする
    await tx.$queryRaw`SELECT 1 FROM "Setting" WHERE "id" = 'main' FOR UPDATE`;
    const tenants = await tx.tenant.findMany({ include: { ...withContract, bills: { where: { period: ym }, select: { id: true } } }, orderBy: { code: "asc" } });
    let made = 0, exists = 0;
    const unset: string[] = [];
    for (const t of tenants) {
      if (!billsIn(t, ym)) continue;
      if (t.bills.length) { exists++; continue; }
      const { lines, missing } = billLines(t);
      if (missing.length) { unset.push(`${t.name}（${missing.join("・")}）`); continue; }
      await tx.bill.create({ data: { number: await nextBillNo(tx), tenantId: t.id, period: ym, title: billTitle(t.cycle, ym), dueDate: dueDate(ym), ...billTotals(lines), lines: { create: lines.map((l, sort) => ({ ...l, sort })) } } });
      made++;
    }
    return { made, exists, unset };
  });
}

export async function nextBillNo(tx: Prisma.TransactionClient) {
  const s = await tx.setting.update({ where: { id: "main" }, data: { billSeq: { increment: 1 } } });
  return `${s.billPrefix}${String(s.billSeq).padStart(5, "0")}`;
}

/** 下書きの明細を書き換えて合計を計算し直す */
export async function saveBillLines(id: string, lines: { name: string; qty: number; unitPrice: number }[], due: Date) {
  if (!lines.length) throw new OpError("明細を1行以上入力してください");
  await db.$transaction(async (tx) => {
    const tot = billTotals(lines);
    if (tot.total > MAX_YEN) throw new OpError("合計の金額が大きすぎます。数量と単価を確認してください");
    const r = await tx.bill.updateMany({ where: { id, status: "DRAFT" }, data: { ...tot, dueDate: due } });
    if (!r.count) throw new OpError("発行した請求書は変更できません");
    await tx.billLine.deleteMany({ where: { billId: id } });
    await tx.billLine.createMany({ data: lines.map((l, sort) => ({ ...l, sort, billId: id })) });
  });
}
