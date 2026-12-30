import { NextResponse } from "next/server";
import { aiErrorMessage, OCR_TYPES, readInvoiceFile } from "@/lib/ai";
import { aiGuard } from "@/lib/ai-guard";
import { countAi } from "@/lib/license";
import { audit } from "@/lib/auth";

export const maxDuration = 120;
const MAX = 10 * 1024 * 1024;

export async function POST(req: Request) {
  const g = await aiGuard();
  if (g.res) return g.res;
  const f = (await req.formData().catch(() => null))?.get("file");
  if (!(f instanceof File) || f.size === 0) return NextResponse.json({ error: "ファイルを選んでください。" }, { status: 400 });
  if (f.size > MAX) return NextResponse.json({ error: "ファイルは10MBまでにしてください。" }, { status: 400 });
  const type = OCR_TYPES.find((t) => t === f.type);
  if (!type) return NextResponse.json({ error: "画像（PNG・JPEG・WebP）かPDFを選んでください。" }, { status: 400 });
  try {
    const r = await readInvoiceFile(Buffer.from(await f.arrayBuffer()), type);
    await countAi(g.s.cid);
    await audit(g.s, "AIで請求書を読み取り", r.vendor);
    return NextResponse.json(r);
  } catch (e) {
    console.error("[ai/read]", e);
    return NextResponse.json({ error: e instanceof Error && e.message === "読み取れませんでした。" ? e.message : aiErrorMessage(e) }, { status: 502 });
  }
}
