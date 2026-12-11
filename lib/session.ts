import { SignJWT, jwtVerify } from "jose";

export const COOKIE = "soumu_session";
export type Session = { uid: string; cid: string; role: "ADMIN" | "EMPLOYEE"; name: string; mcp: boolean };

function key() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET を32文字以上で設定してください");
  return new TextEncoder().encode(s);
}

export async function signSession(s: Session) {
  return new SignJWT(s as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(key());
}

export async function verifySession(token?: string): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    return payload as unknown as Session;
  } catch {
    return null;
  }
}
