import { db } from "./db";
import { addDays, todayStr, ymd } from "./format";
export async function companyPay(cid: string) {
  const co = await db.company.findUniqueOrThrow({ where: { id: cid } });
  return { co, cp: { healthRate: Number(co.healthRate), empInsKind: co.empInsKind, scheduledHours: co.scheduledHours } };
}
export const hmm = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;

/** 日付をまたいで勤務中の、前日の勤怠（出勤から20時間以内で、まだ退勤していないもの。今日すでに出勤していれば対象外） */
export async function openNightShift(employeeId: string, now = new Date()) {
  if (await db.attendance.count({ where: { employeeId, workDate: todayStr(), clockIn: { not: null } } })) return null;
  return db.attendance.findFirst({ where: { employeeId, workDate: ymd(addDays(now, -1)), clockIn: { gte: new Date(now.getTime() - 20 * 3600e3) }, clockOut: null } });
}
