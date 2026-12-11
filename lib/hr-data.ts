import { db } from "./db";
export async function companyPay(cid: string) {
  const co = await db.company.findUniqueOrThrow({ where: { id: cid } });
  return { co, cp: { healthRate: Number(co.healthRate), empInsKind: co.empInsKind, scheduledHours: co.scheduledHours } };
}
export const hmm = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
