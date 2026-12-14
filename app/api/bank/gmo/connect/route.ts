import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/auth";
import { authorizeUrl, gmoConfig } from "@/lib/bank/gmo";

/** 銀行の画面へ移動して、AI総務が口座を見ることを許可してもらう */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s || s.role !== "ADMIN") return NextResponse.redirect(new URL("/login", req.url));
  const cfg = gmoConfig();
  if (!cfg || cfg.mode !== "oauth") return NextResponse.redirect(new URL("/bank/settings?error=" + encodeURIComponent("GMOあおぞらネット銀行のキー（GMO_AOZORA_CLIENT_ID など）が .env に設定されていません"), req.url));
  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(authorizeUrl(cfg, state));
  res.cookies.set("gmo_state", state, { httpOnly: true, sameSite: "lax", path: "/api/bank/gmo", maxAge: 600 });
  return res;
}
