import { SignJWT, jwtVerify } from "jose";

// Cookie はポートが違っても共有されるため、AI総務本体（soumu_session）とは別の名前にする
export const COOKIE = "soumu_host_session";
export type Session = { uid: string; name: string; role: "ADMIN" | "STAFF"; mcp: boolean };

function key() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET を32文字以上で設定してください");
  return new TextEncoder().encode(s);
}

export async function signSession(s: Session) {
  return new SignJWT({ ...s }).setProtectedHeader({ alg: "HS256" }).setAudience("soumu-host").setIssuedAt().setExpirationTime("12h").sign(key());
}

export async function verifySession(token?: string): Promise<Session | null> {
  if (!token) return null;
  try {
    return (await jwtVerify(token, key(), { audience: "soumu-host" })).payload as unknown as Session;
  } catch {
    return null;
  }
}
