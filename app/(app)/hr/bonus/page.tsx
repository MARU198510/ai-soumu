import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseYmd, todayStr, ymd, yen } from "@/lib/format";
import { previewBonus } from "@/lib/hr-ops";
import { saveBonus } from "@/app/actions/hr";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "賞与" };

export default async function Bonus({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const emps = await db.employee.findMany({ where: { companyId: s.cid, active: true }, orderBy: { code: "asc" } });
  const name = one(sp.name) || "冬季賞与", paidOn = one(sp.paidOn) || todayStr();
  const amounts: Record<string, number> = {};
  for (const e of emps) { const v = Number(one(sp["a_" + e.id])); if (v > 0) amounts[e.id] = Math.round(v); }
  const preview = Object.keys(amounts).length ? await previewBonus(s.cid, parseYmd(paidOn), amounts) : [];
  const runs = await db.bonusRun.findMany({ where: { companyId: s.cid }, include: { slips: { include: { employee: true } } }, orderBy: { paidOn: "desc" } });
  return (
    <>
      <Top title="賞与" lead="金額を入れて「計算する」を押すと、社会保険料と所得税を計算して確認できます。" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <form className="card form" style={{ maxWidth: 760 }}>
        <div className="cols">
          <label className="f">名前<input name="name" defaultValue={name} /></label>
          <label className="f">支給日<input name="paidOn" type="date" defaultValue={paidOn} /></label>
        </div>
        {emps.map((e) => <label key={e.id} className="f" style={{ gridTemplateColumns: "minmax(0,1fr) 200px", alignItems: "center" }}><span>{e.name}<span className="small mut">（基本給 {yen(e.baseSalary)}）</span></span><input name={`a_${e.id}`} type="number" min={0} defaultValue={amounts[e.id] ?? ""} placeholder="0" /></label>)}
        <div><button className="btn">計算する</button></div>
      </form>
      {preview.length > 0 && (
        <form action={saveBonus} className="card" style={{ marginTop: 16 }}>
          <h2>計算結果（{name}・{paidOn}支給）</h2>
          <input type="hidden" name="name" value={name} /><input type="hidden" name="paidOn" value={paidOn} />
          {preview.map((r) => <input key={r.employee.id} type="hidden" name={`a_${r.employee.id}`} value={r.amount} />)}
          <div className="tbl"><table>
            <thead><tr><th>氏名</th><th className="r">賞与額</th><th className="r">標準賞与額</th><th className="r">健康保険</th><th className="r">介護</th><th className="r">支援金</th><th className="r">厚生年金</th><th className="r">雇用保険</th><th className="r">所得税</th><th className="r">差引支給</th></tr></thead>
            <tbody>{preview.map((r) => <tr key={r.employee.id}><td>{r.employee.name}</td><td className="r">{yen(r.amount)}</td><td className="r">{yen(r.stdBonus)}</td><td className="r">{yen(r.healthIns)}</td><td className="r">{yen(r.careIns)}</td><td className="r">{yen(r.childSupport)}</td><td className="r">{yen(r.pension)}</td><td className="r">{yen(r.employmentIns)}</td><td className="r">{yen(r.incomeTax)}</td><td className="r"><b>{yen(r.net)}</b></td></tr>)}</tbody>
          </table></div>
          <p className="small mut">所得税は「前月の給与の額＋賞与の6分の1」で月額表を当てはめて6倍する方法で計算しています。通常は「賞与に対する源泉徴収税額の算出率の表」を使うため、金額が少し異なることがあります。</p>
          <button className="btn pri">この内容で確定する</button>
        </form>
      )}
      <section className="card" style={{ marginTop: 16 }}>
        <h2>これまでの賞与</h2>
        {runs.map((r) => <details key={r.id} style={{ borderBottom: "1px solid var(--line)", padding: "8px 0" }}><summary style={{ cursor: "pointer" }}>{r.name}（{ymd(r.paidOn)}・{r.slips.length}人・総額 {yen(r.slips.reduce((a, b) => a + b.amount, 0))}）</summary>
          <ul className="list">{r.slips.map((b) => <li key={b.id}><span>{b.employee.name}</span><span className="nw">支給 {yen(b.amount)}／差引 {yen(b.net)}</span></li>)}</ul></details>)}
        {!runs.length && <p className="mut">まだありません。</p>}
      </section>
    </>
  );
}
