import { NextResponse } from "next/server";
import { aiErrorMessage, runAssistant, type ChatTurn } from "@/lib/ai";
import { aiGuard } from "@/lib/ai-guard";
import { countAi } from "@/lib/license";

export const maxDuration = 120;

export async function POST(req: Request) {
  const g = await aiGuard();
  if (g.res) return g.res;
  const body = (await req.json().catch(() => null)) as { messages?: ChatTurn[] } | null;
  const history = (body?.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.text === "string" && m.text.trim())
    .map((m) => ({ role: m.role, text: m.text.slice(0, 4000) }));
  if (!history.length || history[history.length - 1].role !== "user") return NextResponse.json({ error: "質問を入力してください。" }, { status: 400 });
  // 先頭は利用者の発言にそろえる
  while (history.length && history[0].role !== "user") history.shift();
  try {
    const r = await runAssistant(g.s, history);
    await countAi(g.s.cid);
    return NextResponse.json(r);
  } catch (e) {
    console.error("[ai/chat]", e);
    return NextResponse.json({ error: aiErrorMessage(e) }, { status: 502 });
  }
}
