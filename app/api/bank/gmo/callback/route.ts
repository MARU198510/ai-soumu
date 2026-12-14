import { NextResponse, type NextRequest } from "next/server";
import { audit, getSession } from "@/lib/auth";
import { exchangeCode } from "@/lib/bank/gmo";

export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s || s.role !== "ADMIN") return NextResponse.redirect(new URL("/login", req.url));
  const go = (q: string) => { const r = NextResponse.redirect(new URL(`/bank/settings?${q}`, req.url)); r.cookies.delete({ name: "gmo_state", path: "/api/bank/gmo" }); return r; };
  const p = req.nextUrl.searchParams;
  if (p.get("error")) return go("error=" + encodeURIComponent(`銀行の画面で許可されませんでした（${p.get("error_description") ?? p.get("error")}）`));
  const state = req.cookies.get("gmo_state")?.value;
  if (!state || state !== p.get("state")) return go("error=" + encodeURIComponent("接続の確認に失敗しました。もう一度「銀行と接続する」を押してください"));
  try {
    await exchangeCode(s.cid, p.get("code") ?? "");
  } catch (e) {
    return go("error=" + encodeURIComponent((e as Error).message));
  }
  await audit(s, "GMOあおぞらネット銀行と接続");
  return go("ok=" + encodeURIComponent("銀行と接続しました。「銀行から取り込む」で残高と明細を読み込めます"));
}
