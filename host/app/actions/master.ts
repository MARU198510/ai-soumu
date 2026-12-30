"use server";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { audit, hashPassword, requireAdmin } from "@/lib/auth";
import { attempt, back, int, str } from "@/lib/action";
import { OpError } from "@/lib/errors";
import { FEATURES } from "@/lib/contract";
import { getSetting } from "@/lib/setting";

/** 空欄は null（未設定・制限なし） */
const optInt = (f: FormData, k: string, label: string) => {
  if (str(f, k) === "") return null;
  const n = int(f, k);
  if (!(n >= 0 && n <= 100_000_000)) throw new OpError(`${label}は0以上の数字にしてください`);
  return n;
};

export async function savePlan(id: string, f: FormData) {
  const s = await requireAdmin();
  return attempt("/plans", "プランを保存しました", async () => {
    const name = str(f, "name");
    if (!name) throw new OpError("プラン名を入力してください");
    await db.plan.update({
      where: { id },
      data: {
        name, target: str(f, "target"), support: str(f, "support"),
        priceMonthly: optInt(f, "priceMonthly", "月額"), priceYearly: optInt(f, "priceYearly", "年額"),
        maxAdmins: optInt(f, "maxAdmins", "会社アカウント"), maxEmployees: optInt(f, "maxEmployees", "従業員"), maxWarehouses: optInt(f, "maxWarehouses", "倉庫"),
        aiMonthly: optInt(f, "aiMonthly", "AIの回数") ?? 0,
        features: FEATURES.filter((x) => f.get(`f_${x.key}`) === "on").map((x) => x.key),
      },
    });
    await audit(s, "プランを変更", name);
  });
}

export async function saveOptions(f: FormData) {
  const s = await requireAdmin();
  return attempt("/plans", "オプションの料金を保存しました", async () => {
    const list = (await db.option.findMany()).map((o) => ({ id: o.id, priceMonthly: optInt(f, `m_${o.id}`, `${o.name}の月額`), priceYearly: optInt(f, `y_${o.id}`, `${o.name}の年額`) }));
    await db.$transaction(list.map(({ id, ...data }) => db.option.update({ where: { id }, data })));
    await audit(s, "オプションの料金を変更");
  });
}

export async function saveSetting(f: FormData) {
  const s = await requireAdmin();
  return attempt("/settings", "設定を保存しました", async () => {
    await getSetting();
    const publicUrl = str(f, "publicUrl").replace(/\/+$/, "");
    if (publicUrl) {
      const u = URL.canParse(publicUrl) ? new URL(publicUrl) : null;
      const local = u && ["localhost", "127.0.0.1"].includes(u.hostname);
      if (!u || !(u.protocol === "https:" || (u.protocol === "http:" && local))) throw new OpError("URLは https:// で始まるものを入力してください（このPCで試すときだけ http://localhost も使えます）");
    }
    const n = (k: string, label: string, min: number, max: number) => {
      const v = int(f, k);
      if (!(v >= min && v <= max)) throw new OpError(`${label}は${min}〜${max}で入力してください`);
      return v;
    };
    await db.setting.update({
      where: { id: "main" },
      data: {
        companyName: str(f, "companyName"), address: str(f, "address"), phone: str(f, "phone"), email: str(f, "email"), invoiceRegNo: str(f, "invoiceRegNo"), bankInfo: str(f, "bankInfo"),
        billPrefix: str(f, "billPrefix") || "AS-", publicUrl, trialDays: n("trialDays", "お試しの日数", 1, 365), trialAi: n("trialAi", "お試しのAI回数", 0, 100000), graceDays: n("graceDays", "通信できない日数", 21, 365),
      },
    });
    await audit(s, "設定を変更");
  });
}

export async function addOperator(f: FormData) {
  const s = await requireAdmin();
  const name = str(f, "name"), email = str(f, "email").toLowerCase();
  if (!name || !email) back("/admin/operators", { error: "名前とメールアドレスを入力してください" });
  if (await db.operator.findUnique({ where: { email } })) back("/admin/operators", { error: "このメールアドレスはすでに登録されています" });
  const pw = `a1${randomBytes(9).toString("base64url")}`;
  await db.operator.create({ data: { name, email, role: str(f, "role") === "ADMIN" ? "ADMIN" : "STAFF", passwordHash: await hashPassword(pw), mustChangePassword: true } });
  await audit(s, "担当者を追加", name);
  return { name, email, password: pw };
}

export async function setOperatorActive(id: string, active: boolean) {
  const s = await requireAdmin();
  return attempt("/admin/operators", "変更しました", async () => {
    if (id === s.uid) throw new OpError("自分のアカウントは停止できません");
    const u = await db.operator.findUniqueOrThrow({ where: { id } });
    await db.operator.update({ where: { id }, data: { active } });
    if (u.active !== active) await audit(s, active ? "担当者を再開" : "担当者を停止", u.name);
  });
}
