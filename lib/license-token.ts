import { createPublicKey, verify } from "node:crypto";

/** ライセンスの中身。運営管理システム（host/）が署名し、AI総務は公開鍵で確かめる */
export type LicensePayload = {
  v: 1;
  id: string; // 契約企業のID
  ver: number; // 再発行すると増える
  code: string;
  name: string;
  plan: string;
  status: "trial" | "active" | "suspended" | "ended";
  features: string[];
  limits: { admins: number | null; employees: number | null; warehouses: number | null; ai: number };
  iat: number; // 発行日時（ミリ秒）
  exp: number; // 有効期限（ミリ秒）
};

const PREFIX = "AIS1";

/** 署名を確かめて中身を返す。正しくなければ null（期限は見ない） */
export function readLicense(token: string | null | undefined, publicKey: string): LicensePayload | null {
  try {
    const [p, body, sig, rest] = (token ?? "").trim().split(".");
    if (p !== PREFIX || !body || !sig || rest !== undefined) return null;
    const key = createPublicKey({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
    if (!verify(null, Buffer.from(`${PREFIX}.${body}`), key, Buffer.from(sig, "base64url"))) return null;
    const d = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as LicensePayload;
    return d.v === 1 ? d : null;
  } catch {
    return null;
  }
}

/** 版の比較（a が新しければ正） */
export function compareVersion(a: string, b: string) {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
