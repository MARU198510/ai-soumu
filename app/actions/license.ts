"use server";
import { requireAdmin } from "@/lib/auth";
import { back } from "@/lib/action";
import { checkLicense } from "@/lib/license";

export async function checkNow() {
  await requireAdmin();
  const r = await checkLicense();
  back("/license", r.ok ? { ok: r.message } : { error: r.message });
}
