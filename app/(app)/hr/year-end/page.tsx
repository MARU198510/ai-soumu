import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { yen } from "@/lib/format";
import { finalizeYearEnd, saveYearEnd } from "@/app/actions/hr";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "年末調整" };

export default async function YearEnd({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const year = Number(one(sp.y)) || new Date().getFullYear();
  const emps = await db.employee.findMany({ where: { companyId: s.cid, active: true }, orderBy: { code: "asc" }, include: { yearEnd: { where: { year } } } });
  return (
    <>
      <Top title={`${year}年分 年末調整`} lead="各人の控除の内容を入れて「計算」を押します。12月の給与を確定してから最終的に確定してください。">
        <form action={finalizeYearEnd.bind(null, year)}><button className="btn pri">全員分を確定する</button></form>
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <p className="small mut">令和8年分の基礎控除（特例加算を含む）、給与所得控除（最低65万円）、配偶者控除・一般の扶養控除（各38万円）、生命保険料控除（上限12万円）、地震保険料控除（上限5万円）、小規模企業共済等掛金、住宅借入金等特別控除の額に対応しています。配偶者特別控除や特定扶養など細かな区分には対応していない簡易版です。</p>
      {emps.map((e) => {
        const y = e.yearEnd[0];
        return (
          <details key={e.id} className="card" style={{ marginBottom: 12 }} open={!y}>
            <summary style={{ cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <b>{e.name}</b>
              <span>{y ? <>{y.difference >= 0 ? `還付 ${yen(y.difference)}` : `徴収 ${yen(-y.difference)}`}　{y.finalizedAt ? <Badge tone="ok">確定</Badge> : <Badge tone="warn">計算済み</Badge>}</> : <Badge>未計算</Badge>}</span>
            </summary>
            <form action={saveYearEnd.bind(null, e.id, year)} className="form" style={{ marginTop: 12, maxWidth: "none" }}>
              <div className="cols">
                <label className="f">生命保険料控除額<input name="lifeInsurance" type="number" min={0} defaultValue={y?.lifeInsurance ?? 0} /></label>
                <label className="f">地震保険料控除額<input name="earthquakeIns" type="number" min={0} defaultValue={y?.earthquakeIns ?? 0} /></label>
                <label className="f">小規模企業共済等掛金<small>iDeCoなど</small><input name="smallBizMutual" type="number" min={0} defaultValue={y?.smallBizMutual ?? 0} /></label>
                <label className="f">本人が払った国民年金等<input name="otherSocialIns" type="number" min={0} defaultValue={y?.otherSocialIns ?? 0} /></label>
                <label className="f">住宅ローン控除額<input name="housingLoanCredit" type="number" min={0} defaultValue={y?.housingLoanCredit ?? 0} /></label>
                <label className="f">扶養親族の数（一般）<input name="dependents" type="number" min={0} defaultValue={y?.dependents ?? e.dependents} /></label>
              </div>
              <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" name="hasSpouse" defaultChecked={y?.hasSpouse} style={{ width: 22, minHeight: 22 }} />控除対象配偶者がいる</label>
              <div><button className="btn">計算</button></div>
            </form>
            {y && (
              <table style={{ marginTop: 12, maxWidth: 560 }}><tbody>
                {([["支払金額（課税分）", y.totalPay], ["給与所得控除後の金額", y.employmentIncome], ["社会保険料等", y.socialIns], ["所得控除の合計", y.deductionsTotal], ["課税所得", y.taxable], ["年税額", y.annualTax], ["源泉徴収した額", y.withheld]] as [string, number][]).map(([k, v]) => <tr key={k}><td>{k}</td><td className="r">{yen(v)}</td></tr>)}
                <tr><td><b>{y.difference >= 0 ? "還付する額" : "徴収する額"}</b></td><td className="r"><b>{yen(Math.abs(y.difference))}</b></td></tr>
              </tbody></table>
            )}
            {y?.finalizedAt && <p><Link href={`/hr/withholding/${y.id}`}>源泉徴収票を表示</Link></p>}
          </details>
        );
      })}
    </>
  );
}
