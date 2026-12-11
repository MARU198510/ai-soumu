"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
const T = [["/hr", "従業員・給与"], ["/hr/bonus", "賞与"], ["/hr/leave", "有給休暇"], ["/hr/insurance", "社会保険"], ["/hr/year-end", "年末調整"], ["/hr/ledgers", "法定帳簿"]];
export function HrTabs() {
  const p = usePathname();
  if (p.startsWith("/hr/payslip") || p.startsWith("/hr/withholding")) return null;
  return <nav className="tabs noprint">{T.map(([h, l]) => <Link key={h} href={h} className={(h === "/hr" ? p === "/hr" || p.startsWith("/hr/employees") : p.startsWith(h)) ? "on" : ""}>{l}</Link>)}</nav>;
}
