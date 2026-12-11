import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { KENPO_RATES_2026 } from "@/lib/rates";
import { updateCompany } from "@/app/actions/hr";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "会社の設定" };

export default async function Settings({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const c = await db.company.findUniqueOrThrow({ where: { id: s.cid } });
  return (
    <>
      <Top title="会社の設定" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <form action={updateCompany} className="card form" style={{ maxWidth: 760 }}>
        <h2>会社の情報（請求書・発注書に印字）</h2>
        <label className="f"><span className="req">会社名</span><input name="name" defaultValue={c.name} required /></label>
        <label className="f">住所<input name="address" defaultValue={c.address ?? ""} /></label>
        <div className="cols">
          <label className="f">電話番号<input name="phone" defaultValue={c.phone ?? ""} /></label>
          <label className="f">インボイス登録番号<input name="invoiceRegNo" defaultValue={c.invoiceRegNo ?? ""} placeholder="T から始まる13桁" /></label>
        </div>
        <label className="f">振込先<input name="bankInfo" defaultValue={c.bankInfo ?? ""} /></label>
        <h2 style={{ marginTop: 8 }}>給与の設定</h2>
        <div className="cols">
          <label className="f">協会けんぽの都道府県<select name="kenpoPref" defaultValue={c.kenpoPref}>{Object.entries(KENPO_RATES_2026).map(([k, v]) => <option key={k} value={k}>{k}（{v}%）</option>)}<option value="その他">その他（右に料率を入力）</option></select></label>
          <label className="f">健康保険料率（%）<small>都道府県を選ぶと自動で入ります</small><input name="healthRate" type="number" step="0.01" defaultValue={Number(c.healthRate)} /></label>
          <label className="f">雇用保険の事業の種類<select name="empInsKind" defaultValue={c.empInsKind}><option value="一般">一般の事業</option><option value="農林水産清酒">農林水産・清酒製造</option><option value="建設">建設の事業</option></select></label>
        </div>
        <div className="cols">
          <label className="f">月の所定労働時間<input name="scheduledHours" type="number" min={1} defaultValue={c.scheduledHours} /></label>
          <label className="f">給与の支給日<input name="payDay" type="number" min={1} max={31} defaultValue={c.payDay} /></label>
        </div>
        <p className="small mut" style={{ margin: 0 }}>介護保険 1.62%、子ども・子育て支援金 0.23%、厚生年金 18.3%、源泉所得税（令和8年分）は全国共通のため自動で使われます。</p>
        <div><button className="btn pri">保存する</button></div>
      </form>
    </>
  );
}
