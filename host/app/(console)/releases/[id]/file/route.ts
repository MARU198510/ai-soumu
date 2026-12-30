import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s || s.mcp || s.role !== "ADMIN") return new Response("forbidden", { status: 403 });
  const r = await db.release.findUnique({ where: { id: (await params).id } });
  if (!r) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(r.file), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${r.fileName}"` } });
}
