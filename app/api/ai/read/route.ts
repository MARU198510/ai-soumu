import { NextResponse } from "next/server";
import { aiErrorMessage, aiProvider, OCR_TYPES, readInvoiceFile } from "@/lib/ai";
import { aiGuard } from "@/lib/ai-guard";
import { countAi } from "@/lib/license";
import { audit } from "@/lib/auth";

export const maxDuration = 120;
const MAX = 10 * 1024 * 1024;
const MAX_PAGES = 3;

export async function POST(req: Request) {
  const g = await aiGuard();
  if (g.res) return g.res;
  const fd = await req.formData().catch(() => null);
  const files = (fd?.getAll("file") ?? []).filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return NextResponse.json({ error: "ファイルを選んでください。" }, { status: 400 });
  if (files.length > MAX_PAGES || files.reduce((a, f) => a + f.size, 0) > MAX) return NextResponse.json({ error: "ファイルは10MBまでにしてください。" }, { status: 400 });
  // PDFのままでは無料AIが読めないので、画面側で画像か文字に直してから届く
  const local = aiProvider() === "ollama";
  const types = files.map((f) => OCR_TYPES.find((t) => t === f.type && !(local && t === "application/pdf")));
  if (types.some((t) => !t)) return NextResponse.json({ error: "画像（PNG・JPEG・WebP）かPDFを選んでください。" }, { status: 400 });
  const text = local ? String(fd?.get("text") ?? "").slice(0, 8000) : "";
  try {
    const r = await readInvoiceFile(await Promise.all(files.map(async (f, i) => ({ data: Buffer.from(await f.arrayBuffer()), type: types[i]! }))), text);
    await countAi(g.s.cid);
    await audit(g.s, "AIで請求書を読み取り", r.vendor);
    return NextResponse.json(r);
  } catch (e) {
    console.error("[ai/read]", e);
    return NextResponse.json({ error: e instanceof Error && e.message === "読み取れませんでした。" ? e.message : aiErrorMessage(e) }, { status: 502 });
  }
}
