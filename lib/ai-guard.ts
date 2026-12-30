import "server-only";
import { NextResponse } from "next/server";
import { getSession } from "./auth";
import { aiEnabled } from "./ai";
import { aiLimitProblem, licenseGate } from "./license";

/** AI の API は会社アカウントだけが使える */
export async function aiGuard() {
  const s = await getSession();
  if (!s || s.mcp || s.role !== "ADMIN") return { res: NextResponse.json({ error: "この機能は会社アカウントだけが使えます。" }, { status: 403 }) };
  if (!aiEnabled()) return { res: NextResponse.json({ error: "AI機能はまだ使えません。管理者がAPIキー（ANTHROPIC_API_KEY）を設定すると使えるようになります。" }, { status: 503 }) };
  const ng = (await licenseGate()) ?? (await aiLimitProblem());
  if (ng) return { res: NextResponse.json({ error: ng }, { status: 403 }) };
  return { s };
}
