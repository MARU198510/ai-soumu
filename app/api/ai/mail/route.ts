import { NextResponse } from "next/server";
import { aiErrorMessage, draftEmail } from "@/lib/ai";
import { aiGuard } from "@/lib/ai-guard";
import { countAi } from "@/lib/license";
import { db } from "@/lib/db";

export const maxDuration = 60;

export async function POST(req: Request) {
  const g = await aiGuard();
  if (g.res) return g.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, string>;
  const s = (k: string, n = 2000) => String(b[k] ?? "").trim().slice(0, n);
  if (!s("purpose")) return NextResponse.json({ error: "メールの目的を選んでください。" }, { status: 400 });
  const co = await db.company.findUnique({ where: { id: g.s.cid }, select: { name: true } });
  try {
    const r = await draftEmail({
      purpose: s("purpose", 200), tone: s("tone", 50) || "丁寧", company: co?.name ?? "", sender: g.s.name,
      to: s("to", 200), facts: s("facts"), request: s("request"),
    });
    await countAi(g.s.cid);
    return NextResponse.json(r);
  } catch (e) {
    console.error("[ai/mail]", e);
    return NextResponse.json({ error: aiErrorMessage(e) }, { status: 502 });
  }
}
