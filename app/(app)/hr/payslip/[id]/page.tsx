import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { hmm } from "@/lib/hr-data";
import { PrintButton } from "@/components/PrintButton";
import { SlipTable } from "@/components/SlipTable";
import { yen } from "@/lib/format";

/** 給与明細（会社アカウントは全員分、従業員は自分の分だけ） */
export default async function Payslip({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser();
  const { id } = await params;
  const p = await db.payslip.findFirst({ where: { id, run: { companyId: s.cid } }, include: { run: { include: { company: true } }, employee: { include: { user: true } } } });
  if (!p) notFound();
  if (s.role !== "ADMIN" && p.employee.user?.id !== s.uid) redirect("/me");
  return (
    <>
      <div className="actions noprint" style={{ marginBottom: 16 }}><Link className="btn" href={s.role === "ADMIN" ? "/hr" : "/me"}>戻る</Link><PrintButton /></div>
      <article className="card" style={{ maxWidth: 820 }}>
        <h1 style={{ textAlign: "center" }}>{p.run.yearMonth.replace("-", "年")}月分 給与明細</h1>
        <p style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}><span><b style={{ fontSize: 18 }}>{p.employee.name}</b> 様（{p.employee.code}）</span><span>{p.run.company.name}</span></p>
        <p className="small mut">出勤 {p.workDays}日　時間外 {hmm(p.overtimeMin)}　深夜 {hmm(p.lateNightMin)}　休日 {hmm(p.holidayMin)}　標準報酬月額 {yen(p.stdMonthly)}</p>
        <SlipTable
          pay={[["基本給", p.base], ["手当", p.allowances], ["時間外・深夜・休日手当", p.overtimePay], ["通勤手当（非課税）", p.commute], ["欠勤控除", -p.absenceDeduct]]}
          ded={[["健康保険", p.healthIns], ["介護保険", p.careIns], ["子ども・子育て支援金", p.childSupport], ["厚生年金", p.pension], ["雇用保険", p.employmentIns], ["所得税", p.incomeTax], ["住民税", p.residentTax]]}
          net={p.net}
        />
      </article>
    </>
  );
}
