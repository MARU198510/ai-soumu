import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { downloadLatest } from "@/lib/license";

export async function GET(req: Request) {
  const s = await getSession();
  if (!s || s.mcp || s.role !== "ADMIN") return new Response("forbidden", { status: 403 });
  try {
    return new Response(new Uint8Array(await downloadLatest()), { headers: { "content-type": "application/zip", "content-disposition": "attachment; filename=ai-soumu-update.zip" } });
  } catch (e) {
    return NextResponse.redirect(new URL("/license?error=" + encodeURIComponent((e as Error).message), req.url));
  }
}
