import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { yen } from "@/lib/format";
import { PrintButton } from "@/components/PrintButton";

/** 源泉徴収票（簡易様式）。本人は自分の分だけ見られる（電子交付） */
export default async function Withholding({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser();
  const { id } = await params;
  const y = await db.yearEndAdjustment.findFirst({ where: { id, employee: { companyId: s.cid }, finalizedAt: { not: null } }, include: { employee: { include: { company: true, user: true } } } });
  if (!y) notFound();
  if (s.role !== "ADMIN" && y.employee.user?.id !== s.uid) redirect("/me");
  const e = y.employee;
  const rows: [string, string][] = [
    ["支払を受ける者", `${e.name}　${e.address ?? ""}`], ["種別", "給料・賞与"], ["支払金額", yen(y.totalPay)], ["給与所得控除後の金額", yen(y.employmentIncome)],
    ["所得控除の額の合計額", yen(y.deductionsTotal)], ["源泉徴収税額", yen(y.annualTax)], ["社会保険料等の金額", yen(y.socialIns)],
    ["生命保険料の控除額", yen(Math.min(y.lifeInsurance, 120000))], ["地震保険料の控除額", yen(Math.min(y.earthquakeIns, 50000))], ["住宅借入金等特別控除の額", yen(y.housingLoanCredit)],
    ["控除対象配偶者", y.hasSpouse ? "有" : "無"], ["控除対象扶養親族の数", `${y.dependents}人`], ["支払者", `${e.company.name}　${e.company.address ?? ""}`],
  ];
  return (
    <>
      <div className="actions noprint" style={{ marginBottom: 16 }}><Link className="btn" href={s.role === "ADMIN" ? `/hr/year-end?y=${y.year}` : "/me"}>戻る</Link><PrintButton /></div>
      <article className="card" style={{ maxWidth: 720 }}>
        <h1 style={{ textAlign: "center" }}>{y.year}年分 給与所得の源泉徴収票</h1>
        <table><tbody>{rows.map(([k, v]) => <tr key={k}><th style={{ width: "40%" }}>{k}</th><td>{v}</td></tr>)}</tbody></table>
        <p className="small mut">税務署提出用の正式な様式ではありません。提出や交付の様式は国税庁の様式に転記してください。</p>
      </article>
    </>
  );
}
