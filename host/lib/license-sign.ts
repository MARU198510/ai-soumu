import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import type { LicensePayload } from "./license-token";

/** 署名鍵（Ed25519）を作る。秘密鍵はこのシステムのデータベースの外に出さない */
export function newKeyPair() {
  const k = generateKeyPairSync("ed25519");
  return {
    publicKey: k.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
    privateKey: k.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
  };
}

export function signLicense(p: LicensePayload, privateKey: string) {
  const body = `AIS1.${Buffer.from(JSON.stringify(p)).toString("base64url")}`;
  const key = createPrivateKey({ key: Buffer.from(privateKey, "base64"), format: "der", type: "pkcs8" });
  return `${body}.${sign(null, Buffer.from(body), key).toString("base64url")}`;
}
