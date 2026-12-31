import { readFile } from "node:fs/promises";
import { join } from "node:path";

// 請求書PDFを画像に直す部品（pdf.js）を配る。決まったファイルだけを返す
const OK = /^(legacy\/build\/pdf(\.worker)?\.min\.mjs|cmaps\/[\w-]+\.bcmap|standard_fonts\/[\w-]+\.(pfb|ttf)|wasm\/[\w-]+\.(wasm|js))$/;
const TYPES: Record<string, string> = { mjs: "text/javascript", js: "text/javascript", wasm: "application/wasm" };

export async function GET(_: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const p = (await params).path.join("/");
  if (!OK.test(p)) return new Response("Not found", { status: 404 });
  const data = await readFile(join(process.cwd(), "node_modules/pdfjs-dist", p)).catch(() => null);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "content-type": TYPES[p.split(".").pop()!] ?? "application/octet-stream", "cache-control": "private, max-age=3600" } });
}
