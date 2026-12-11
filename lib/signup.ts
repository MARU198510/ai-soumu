import "server-only";
import { db } from "./db";

/** 新しい会社の登録を受け付けるか。最初の1社は登録でき、それ以降は ALLOW_REGISTER=true のときだけ */
export async function registrationOpen() {
  if (process.env.ALLOW_REGISTER === "true") return true;
  return (await db.company.count()) === 0;
}
