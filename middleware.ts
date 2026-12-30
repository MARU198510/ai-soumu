import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, verifySession } from "./lib/session";

const PUBLIC = ["/login", "/register"];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname.startsWith(p))) return NextResponse.next();
  const s = await verifySession(req.cookies.get(COOKIE)?.value);
  if (!s) return NextResponse.redirect(new URL("/login", req.url));
  // ライセンスの確認（lib/license.ts）で、どの画面への操作かを使う
  const headers = new Headers(req.headers);
  headers.set("x-soumu-path", pathname);
  headers.set("x-soumu-method", req.method);
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/((?!_next|favicon.ico|api/health).*)"] };
