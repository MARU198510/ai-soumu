import { NextResponse } from "next/server";
import { aiErrorMessage, explainForecast } from "@/lib/ai";
import { aiGuard } from "@/lib/ai-guard";
import { countAi } from "@/lib/license";
import { buildForecast, forecastBrief, parseScenario } from "@/lib/forecast-data";

export const maxDuration = 60;

export async function POST(req: Request) {
  const g = await aiGuard();
  if (g.res) return g.res;
  const b = (await req.json().catch(() => ({}))) as { query?: string };
  const q = Object.fromEntries(new URLSearchParams(String(b.query ?? "").slice(0, 500)));
  const f = await buildForecast(g.s.cid, parseScenario(q));
  try {
    const r = await explainForecast(forecastBrief(f));
    await countAi(g.s.cid);
    return NextResponse.json(r);
  } catch (e) {
    console.error("[ai/forecast]", e);
    return NextResponse.json({ error: aiErrorMessage(e) }, { status: 502 });
  }
}
