import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, verifySession } from "./lib/session";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/login" || pathname === "/setup") return NextResponse.next();
  if (!(await verifySession(req.cookies.get(COOKIE)?.value))) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}

// /api/v1 は、お客さまのAI総務がライセンスキーで通信する窓口
export const config = { matcher: ["/((?!_next|favicon.ico|api/v1/).*)"] };
