"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit, requireAdmin, requireOp } from "@/lib/auth";
import { attempt, back, int, str } from "@/lib/action";
import { OpError } from "@/lib/errors";
import { addDays, parseYmd, todayStr } from "@/lib/format";
import { getSetting } from "@/lib/setting";
import { issueLicense } from "@/lib/ops";

const date = (f: FormData, k: string) => {
  const v = str(f, k);
  if (!v) return null;
  const d = parseYmd(v);
  if (Number.isNaN(d.getTime())) throw new OpError("日付が正しくありません");
  return d;
};
const basic = (f: FormData) => ({ name: str(f, "name"), contactName: str(f, "contactName"), email: str(f, "email"), phone: str(f, "phone"), address: str(f, "address"), memo: str(f, "memo") });

export async function createTenant(f: FormData) {
  const s = await requireOp();
  const b = basic(f);
  if (!b.name) back("/tenants/new", { error: "会社名を入力してください" });
  const plan = await db.plan.findUnique({ where: { id: str(f, "planId") } });
  if (!plan) back("/tenants/new", { error: "プランを選んでください" });
  const st = await getSetting();
  const trialEnd = addDays(parseYmd(todayStr()), st.trialDays - 1);
  const t = await db.$transaction(async (tx) => {
    const { tenantSeq } = await tx.setting.update({ where: { id: "main" }, data: { tenantSeq: { increment: 1 } } });
    return tx.tenant.create({ data: { ...b, code: `C-${String(tenantSeq).padStart(4, "0")}`, planId: plan.id, status: "TRIAL", trialEnd } });
  });
  await audit(s, "契約企業を登録", `${t.code} ${t.name}`);
  redirect(`/tenants/${t.id}?ok=${encodeURIComponent(`登録しました。お試しは${st.trialDays}日間です。次にライセンスキーを発行してください`)}`);
}

export async function updateTenant(id: string, f: FormData) {
  const s = await requireOp();
  return attempt(`/tenants/${id}`, "会社の情報を保存しました", async () => {
    const b = basic(f);
    if (!b.name) throw new OpError("会社名を入力してください");
    await db.tenant.update({ where: { id }, data: b });
    await audit(s, "会社の情報を変更", b.name);
  });
}

/** 契約の内容（プラン・オプション・料金・状態） */
export async function updateContract(id: string, f: FormData) {
  const s = await requireAdmin();
  return attempt(`/tenants/${id}`, "契約を保存しました。通信できるお客さまには次の確認で反映されます。通信しないお客さまにはキーを発行し直してください", async () => {
    const status = str(f, "status"), cycle = str(f, "cycle");
    if (status !== "TRIAL" && status !== "ACTIVE" && status !== "SUSPENDED") throw new OpError("状態を選んでください");
    const trialEnd = date(f, "trialEnd"), billFrom = date(f, "billFrom"), endDate = date(f, "endDate");
    if (status === "TRIAL" && !trialEnd) throw new OpError("お試しの終了日を入力してください");
    if (status === "ACTIVE" && !billFrom) throw new OpError("課金の開始日を入力してください");
    const price = str(f, "priceOverride") === "" ? null : int(f, "priceOverride");
    if (price !== null && !(price >= 0 && price <= 100_000_000)) throw new OpError("個別の料金は0〜1億円の数字にしてください");
    const plan = await db.plan.findUnique({ where: { id: str(f, "planId") } });
    if (!plan) throw new OpError("プランを選んでください");
    const options = (await db.option.findMany()).flatMap((o) => {
      const qty = str(f, `opt_${o.id}`) === "" ? 0 : int(f, `opt_${o.id}`);
      if (!(qty >= 0 && qty <= 1000)) throw new OpError(`${o.name} の数を確認してください`);
      return qty ? [{ optionId: o.id, qty }] : [];
    });
    const t = await db.tenant.update({
      where: { id },
      data: { status, cycle: cycle === "YEARLY" ? "YEARLY" : "MONTHLY", trialEnd, billFrom, endDate, priceOverride: price, planId: plan.id, options: { deleteMany: {}, create: options } },
    });
    await audit(s, `契約を変更（${plan.name}・${{ TRIAL: "お試し", ACTIVE: "契約中", SUSPENDED: "停止" }[status]}${endDate ? `・解約日 ${str(f, "endDate")}` : ""}）`, `${t.code} ${t.name}`);
  });
}

export async function issueKey(id: string, f: FormData) {
  const s = await requireAdmin();
  const renew = str(f, "invalidate") === "on";
  return attempt(`/tenants/${id}`, "ライセンスキーを発行しました。下の内容をお客さまに渡してください", async () => {
    const d = date(f, "until");
    if (!d) throw new OpError("有効期限を入力してください");
    const t = await issueLicense(id, addDays(d, 1), renew);
    await audit(s, renew ? "ライセンスキーを再発行（前のキーは無効）" : "ライセンスキーを発行", `${t.code} ${t.name}`);
  });
}
