import { NextResponse } from "next/server";
import { effective } from "@/lib/contract";
import { db } from "@/lib/db";
import { latestRelease, tenantByKey } from "@/lib/ops";

/** 公開中のいちばん新しい版を渡す（お試し中か契約中のお客さまだけ） */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { key?: unknown } | null;
  const r = typeof b?.key === "string" && b.key.length < 8000 ? await tenantByKey(b.key) : null;
  const e = r && effective(r.t);
  if (e !== "ACTIVE" && e !== "TRIAL") return NextResponse.json({ error: "このライセンスキーではダウンロードできません" }, { status: 403 });
  const rel = await latestRelease();
  if (!rel) return NextResponse.json({ error: "公開中の版がありません" }, { status: 404 });
  const { file } = await db.release.findUniqueOrThrow({ where: { id: rel.id }, select: { file: true } });
  return new Response(new Uint8Array(file), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${rel.fileName}"`, "x-sha256": rel.sha256 } });
}
