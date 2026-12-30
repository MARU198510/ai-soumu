// 動きを試すためのサンプル（架空の会社・仮の料金）。本番のデータベースでは使わないでください
import bcrypt from "bcryptjs";
import { db } from "../lib/db";
import { initMaster } from "../lib/setting";
import { issueLicense } from "../lib/ops";
import { addDays, parseYmd, todayStr } from "../lib/format";

async function main() {
  if ((await db.operator.count()) || (await db.tenant.count())) throw new Error("すでにデータがあるため、サンプルは入れません");
  await initMaster();
  await db.setting.update({ where: { id: "main" }, data: { companyName: "サンプル運営株式会社", tenantSeq: 5, trialDays: 30 } });
  await db.operator.create({ data: { name: "運営 太郎", email: "host@example.com", role: "ADMIN", passwordHash: await bcrypt.hash("host-pass-2026", 10) } });
  const price: Record<string, [number, number]> = { LIGHT: [1000, 10000], STANDARD: [2000, 20000], PRO: [3000, 30000] };
  for (const [code, [priceMonthly, priceYearly]] of Object.entries(price)) await db.plan.update({ where: { code }, data: { priceMonthly, priceYearly } });
  await db.option.updateMany({ data: { priceMonthly: 500, priceYearly: 5000 } });
  const plan = Object.fromEntries((await db.plan.findMany()).map((p) => [p.code, p.id]));
  const today = parseYmd(todayStr()), ago = (n: number) => addDays(today, -n);
  const ai = await db.option.findUniqueOrThrow({ where: { code: "AI" } });
  const t = [
    { name: "あおば商店", planId: plan.STANDARD, status: "ACTIVE" as const, billFrom: ago(90), options: { create: [{ optionId: ai.id, qty: 1 }] } },
    { name: "みどり工務店", planId: plan.PRO, status: "ACTIVE" as const, cycle: "YEARLY" as const, billFrom: ago(200) },
    { name: "さくらカフェ", planId: plan.PRO, status: "TRIAL" as const, trialEnd: addDays(today, 5) },
    { name: "ひかり運送", planId: plan.LIGHT, status: "SUSPENDED" as const, billFrom: ago(150) },
    { name: "つばめ書店", planId: plan.PRO, status: "TRIAL" as const, trialEnd: ago(3) },
  ];
  for (const [i, x] of t.entries()) {
    const r = await db.tenant.create({ data: { code: `C-000${i + 1}`, contactName: "担当者", email: `user${i + 1}@example.com`, ...x } });
    if (i < 2) await issueLicense(r.id, addDays(today, 365), false);
  }
  console.log("サンプルを入れました: host@example.com / host-pass-2026");
}
main().catch((e) => { console.error((e as Error).message); process.exitCode = 1; }).finally(() => db.$disconnect());
