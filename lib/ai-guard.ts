import "server-only";
import { NextResponse } from "next/server";
import { getSession } from "./auth";
import { aiSetupMessage, aiStatus } from "./ai";
import { aiLimitProblem, licenseGate } from "./license";

/** AI の API は会社アカウントだけが使える */
export async function aiGuard() {
  const s = await getSession();
  if (!s || s.mcp || s.role !== "ADMIN") return { res: NextResponse.json({ error: "この機能は会社アカウントだけが使えます。" }, { status: 403 }) };
  const st = await aiStatus();
  if (!st.enabled) return { res: NextResponse.json({ error: aiSetupMessage(st) }, { status: 503 }) };
  const ng = (await licenseGate()) ?? (await aiLimitProblem());
  if (ng) return { res: NextResponse.json({ error: ng }, { status: 403 }) };
  return { s };
}
