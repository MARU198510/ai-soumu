import { NextResponse } from "next/server";
import { z } from "zod";
import { checkin } from "@/lib/ops";
import { todayStr } from "@/lib/format";

const n = z.number().int().min(0).max(100_000_000);
const Body = z.object({
  key: z.string().max(8000),
  version: z.string().max(20).regex(/^\d+\.\d+\.\d+$/),
  usage: z.object({ admins: n, employees: n, warehouses: n, customers: n, invoices: n, posSales: n, aiCalls: n }),
});

/** お客さまのAI総務からの定期連絡 */
export async function POST(req: Request) {
  if (Number(req.headers.get("content-length") ?? 0) > 20_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const r = await checkin(b.data.key, b.data.version, b.data.usage, todayStr());
  return r ? NextResponse.json(r) : NextResponse.json({ error: "このライセンスキーは使えません" }, { status: 403 });
}
