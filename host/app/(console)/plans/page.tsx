import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { FEATURES } from "@/lib/contract";
import { saveOptions, savePlan } from "@/app/actions/master";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "プランと料金" };

export default async function Plans({ searchParams }: { searchParams: SP }) {
  await requireAdmin();
  const sp = await searchParams;
  const [plans, options] = await Promise.all([db.plan.findMany({ orderBy: { sort: "asc" }, include: { _count: { select: { tenants: true } } } }), db.option.findMany({ orderBy: { sort: "asc" } })]);
  return (
    <>
      <Top title="プランと料金" lead="金額はすべて税抜です。空欄の料金は「未設定」となり、請求書を作れません。" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="stack">
        {plans.map((p) => (
          <form key={p.id} action={savePlan.bind(null, p.id)} className="card form" style={{ maxWidth: "none" }}>
            <div className="top" style={{ margin: 0 }}><h2 style={{ margin: 0 }}>{p.name}</h2><div className="actions">{p.priceMonthly === null || p.priceYearly === null ? <Badge tone="warn">料金が未設定</Badge> : null}<Badge>{p._count.tenants}社</Badge></div></div>
            <div className="cols">
              <label className="f">プラン名<input name="name" defaultValue={p.name} required /></label>
              <label className="f">月額（月払い）<input name="priceMonthly" inputMode="numeric" placeholder="未設定" defaultValue={p.priceMonthly ?? ""} /></label>
              <label className="f">年額（年払い）<input name="priceYearly" inputMode="numeric" placeholder="未設定" defaultValue={p.priceYearly ?? ""} /></label>
            </div>
            <div className="cols">
              <label className="f">会社アカウント（名）<input name="maxAdmins" inputMode="numeric" placeholder="制限なし" defaultValue={p.maxAdmins ?? ""} /></label>
              <label className="f">従業員（名）<input name="maxEmployees" inputMode="numeric" placeholder="制限なし" defaultValue={p.maxEmployees ?? ""} /></label>
              <label className="f">倉庫・店舗（か所）<input name="maxWarehouses" inputMode="numeric" placeholder="制限なし" defaultValue={p.maxWarehouses ?? ""} /></label>
              <label className="f">AIの回数（月）<input name="aiMonthly" inputMode="numeric" defaultValue={p.aiMonthly} /></label>
            </div>
            <div><b>使える機能</b> <span className="small mut">顧客・受注・請求・会計はどのプランでも使えます</span>
              <div className="checks" style={{ marginTop: 8 }}>{FEATURES.map((f) => <label className="check" key={f.key}><input type="checkbox" name={`f_${f.key}`} defaultChecked={p.features.includes(f.key)} />{f.label}</label>)}</div></div>
            <div className="cols">
              <label className="f">対象<input name="target" defaultValue={p.target} /></label>
              <label className="f">サポート<input name="support" defaultValue={p.support} /></label>
            </div>
            <div><button className="btn pri">{p.name}を保存</button></div>
          </form>
        ))}
        <form action={saveOptions} className="card">
          <h2>オプション（1つあたり）</h2>
          <div className="tbl"><table><thead><tr><th>オプション</th><th>月額</th><th>年額</th></tr></thead>
            <tbody>{options.map((o) => <tr key={o.id}><td><b>{o.name}</b></td><td><input name={`m_${o.id}`} inputMode="numeric" placeholder="未設定" defaultValue={o.priceMonthly ?? ""} aria-label={`${o.name}の月額`} /></td><td><input name={`y_${o.id}`} inputMode="numeric" placeholder="未設定" defaultValue={o.priceYearly ?? ""} aria-label={`${o.name}の年額`} /></td></tr>)}</tbody></table></div>
          <button className="btn pri" style={{ marginTop: 12 }}>オプションの料金を保存</button>
        </form>
      </div>
    </>
  );
}
