import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { yen } from "@/lib/format";
import { buildStockPlan, COVER_CHOICES, parsePlanSettings } from "@/lib/stock-plan-data";
import { SERVICE_LEVELS } from "@/lib/stock-plan";
import { applyReorderPoints, draftPlanOrders } from "@/app/actions/stock-plan";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "在庫の最適化" };

const TONE: Record<string, string> = { 欠品: "ng", 発注どき: "warn", 適正: "ok", 多すぎ: "pri", 動きなし: "" };

/** 週ごとの販売数の小さな棒（直近12週） */
function Spark({ weekly }: { weekly: number[] }) {
  const max = Math.max(1, ...weekly);
  return (
    <svg viewBox={`0 0 ${weekly.length * 6} 20`} width={weekly.length * 6} height="20" aria-label={`直近${weekly.length}週の販売数 ${weekly.join("、")}`} role="img">
      {weekly.map((w, i) => <rect key={i} x={i * 6} y={20 - Math.max(1, (w / max) * 20)} width="4" height={Math.max(1, (w / max) * 20)} rx="1" fill={w ? "var(--pri)" : "#d5dbe5"}><title>{`${weekly.length - i}週前 ${w}個`}</title></rect>)}
    </svg>
  );
}

export default async function StockPlanPage({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const st = parsePlanSettings({ level: one(sp.level), cover: one(sp.cover) });
  const p = await buildStockPlan(s.cid, st);
  const sm = p.summary;
  const hidden = <><input type="hidden" name="level" value={st.level} /><input type="hidden" name="cover" value={st.cover} /></>;

  return (
    <>
      <Top title="在庫の最適化" lead={`直近${p.weeks}週の売れ行き（受注の出庫とレジ販売）と仕入先の納期から、発注のタイミングと数を提案します。`}>
        <Link className="btn" href="/inventory">在庫へ戻る</Link>
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />

      <div className="kpis">
        <div className="kpi"><div className="l">今発注したほうがよい商品</div><div className="v">{sm.toOrder}品目</div><div className="s">発注額の目安 {yen(sm.orderValue)}（原価）</div></div>
        <div className="kpi"><div className="l">在庫切れ</div><div className={`v ${sm.stockout ? "down" : ""}`}>{sm.stockout}品目</div><div className="s">売れているのに在庫がない商品</div></div>
        <div className="kpi"><div className="l">多すぎる在庫</div><div className="v">{yen(sm.excessValue)}</div><div className="s">原価。うち動きのない商品 {sm.idle}品目</div></div>
        <div className="kpi"><div className="l">発注点の見直し</div><div className="v">{sm.reorderChanges}品目</div><div className="s">今の発注点と提案が違う商品</div></div>
      </div>

      <form className="card inline" style={{ marginBottom: 16 }} method="get">
        <label className="f">欠品させない確率<small>高いほど在庫を多めに持ちます</small>
          <select name="level" defaultValue={st.level}>{Object.keys(SERVICE_LEVELS).map((k) => <option key={k} value={k}>{k}%</option>)}</select>
        </label>
        <label className="f">1回の発注でまかなう日数<small>多いほど発注の回数が減ります</small>
          <select name="cover" defaultValue={st.cover}>{COVER_CHOICES.map((c) => <option key={c} value={c}>{c}日分</option>)}</select>
        </label>
        <button className="btn">この条件で計算</button>
      </form>

      {p.rows.length === 0 ? <div className="card empty">商品がまだ登録されていません。</div> : (
        <form>
          {hidden}
          <div className="tbl">
            <table>
              <thead>
                <tr>
                  <th><span className="sr">選ぶ</span></th><th>商品</th><th>売れ行き（12週）</th><th className="r">1日平均</th><th className="r">在庫</th><th className="r">発注中</th>
                  <th className="r">もつ日数</th><th className="r">今の発注点</th><th className="r">提案の発注点</th><th className="r">今頼む数</th><th>判定</th>
                </tr>
              </thead>
              <tbody>
                {p.rows.map((r) => (
                  <tr key={r.id}>
                    <td><input type="checkbox" name="pid" value={r.id} defaultChecked={r.orderQty > 0 || (r.daily > 0 && r.reorderPoint !== r.reorderAt)} aria-label={`${r.name} を選ぶ`} style={{ width: 20, minHeight: 20 }} /></td>
                    <td><b>{r.name}</b><div className="small mut">{r.code}・{r.supplier ? `${r.supplier}（納期 ${r.leadDays}日）` : "仕入先 未設定"}</div></td>
                    <td><Spark weekly={r.weekly} /></td>
                    <td className="r">{r.daily ? r.daily.toFixed(r.daily < 1 ? 2 : 1) : "-"}</td>
                    <td className="r">{r.stock}</td>
                    <td className="r">{r.onOrder || "-"}</td>
                    <td className={`r ${r.daysLeft !== null && r.daysLeft < r.leadDays ? "down" : ""}`}>{r.daysLeft === null ? "-" : `${r.daysLeft}日`}</td>
                    <td className="r">{r.reorderAt}</td>
                    <td className="r"><b>{r.daily ? r.reorderPoint : "-"}</b>{r.daily > 0 && <div className="small mut">安全在庫 {r.safety}</div>}</td>
                    <td className="r"><b>{r.orderQty || "-"}</b></td>
                    <td><Badge tone={TONE[r.status]}>{r.status}</Badge>{r.excess > 0 && <div className="small mut">多い分 {r.excess}個</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="actions" style={{ marginTop: 12 }}>
            <button className="btn pri" formAction={draftPlanOrders}>選んだ商品の発注書（下書き）を作る</button>
            <button className="btn" formAction={applyReorderPoints}>選んだ商品の発注点を提案の値にする</button>
          </div>
        </form>
      )}

      <details className="card" style={{ marginTop: 16 }}>
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>計算のしかた</summary>
        <ul style={{ marginBottom: 0 }}>
          <li><b>提案の発注点</b> ＝ 1日平均 × 納期 ＋ 安全在庫。在庫（発注中を含む）がこの数を下回ったら発注します。</li>
          <li><b>安全在庫</b>：週ごとの売れ行きのばらつきから、納期のあいだに「欠品させない確率」を満たす分です。</li>
          <li><b>今頼む数</b> ＝ 1日平均 ×（納期 ＋ まかなう日数）＋ 安全在庫 − 在庫 − 発注中。発注点を下回った商品だけ出します。</li>
          <li><b>多すぎ</b>：提案の在庫量の2倍を超える分。<b>動きなし</b>：12週間売れていない商品。値下げや返品を検討してください。</li>
          <li>発注書は下書きで作ります。「発注」画面で内容を確認してから発注してください。</li>
        </ul>
      </details>
    </>
  );
}
