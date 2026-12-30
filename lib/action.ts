import "server-only";
import { redirect } from "next/navigation";
import { MAX_YEN, OpError } from "./errors";

/** 処理結果をクエリで画面に返す（PRG パターン） */
export function back(path: string, msg: { ok?: string; error?: string }): never {
  const u = new URLSearchParams();
  if (msg.ok) u.set("ok", msg.ok);
  if (msg.error) u.set("error", msg.error);
  redirect(`${path}${path.includes("?") ? "&" : "?"}${u}`);
}

export async function attempt(path: string, ok: string, fn: () => Promise<unknown>): Promise<never> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof OpError) back(path, { error: e.message });
    throw e;
  }
  back(path, { ok });
}

export const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const int = (f: FormData, k: string) => {
  const n = Number(String(f.get(k) ?? "").replace(/[,，¥円\s]/g, ""));
  return Math.abs(n) <= MAX_YEN ? Math.round(n) : NaN; // 大きすぎる値・数字でない値は NaN
};

/** 「消費税」の選択（空・10・8）を読む */
export function taxChoice(f: FormData) {
  const v = str(f, "tax");
  return { taxIncluded: v === "10" || v === "8", taxRate: v === "8" ? 8 : 10 };
}
