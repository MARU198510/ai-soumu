import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { aiEnabled } from "@/lib/ai";
import { buildForecast, isDefaultScenario, parseScenario } from "@/lib/forecast-data";
import { ymd, yen } from "@/lib/format";
import { one, Top, type SP } from "@/components/ui";
import { CashChart, SalesChart } from "@/components/ForecastCharts";
import { PrintButton } from "@/components/PrintButton";
import { ForecastAi } from "@/components/ForecastAi";

export const metadata = { title: "売上・資金繰りの予測" };

const METHOD_NOTE: Record<string, string> = {
  季節性あり: "2年以上の実績から、月ごとのクセ（季節の波）と全体の傾向を合わせて予測しています。",
  傾向: "これまでの実績の傾向（増えている・減っている）から予測しています。2年分の実績がたまると、季節の波も考えるようになります。",
  平均: "実績がまだ少ないため、これまでの平均を使っています。",
  データ不足: "売上の実績がまだないため、予測できません。請求書の発行やレジの利用を始めると予測できるようになります。",
};

export default async function ForecastPage({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const q = Object.fromEntries(["sales", "delay", "in", "inm", "out", "outm", "fixed"].map((k) => [k, one(sp[k]) || undefined]));
  const sc = parseScenario(q);
  const basis = one(sp.basis) === "book" ? "book" : "bank";
  const f = await buildForecast(s.cid, sc, new Date(), basis);
  const bk = f.cash.bank;
  const a = f.assumptions, al = f.cash.alerts, rows = f.cash.rows;
  const changed = !isDefaultScenario(sc);
  const next = f.sales.rows[1];
  const cur = f.sales.rows[0];

  const bars = [
    ...f.history.map((h) => ({ label: h.label, value: h.total, kind: "actual" as const })),
    ...f.sales.rows.map((r, i) => ({ label: r.label, value: r.value, kind: i === 0 ? ("current" as const) : ("forecast" as const), actual: i === 0 ? f.actualThisMonth : undefined, low: r.low, high: r.high })),
  ];
  const cashPoints = [{ label: "今日", value: f.cash.openingCash }, ...rows.map((r) => ({ label: r.label.replace("（今月）", "末"), value: r.closing }))];
  const neg = (n: number) => (n < 0 ? "r neg" : "r");
  const line = (label: string, vals: number[], cls = "") => (
    <tr className={cls}><td className={cls === "" ? "sub" : ""}>{label}</td>{vals.map((v, i) => <td key={i} className={neg(v)}>{v ? yen(v) : "-"}</td>)}</tr>
  );

  return (
    <>
      <Top title="売上・資金繰りの予測" lead={`${ymd(f.asOf)} 時点のデータから、今月を含む${rows.length}か月先までを予測します。数字は目安です。`}>
        <PrintButton />
      </Top>

      {f.sales.method === "データ不足" && <div className="alert warn" role="status">{METHOD_NOTE["データ不足"]}</div>}
      {al.shortage ? (
        <div className="alert ng" role="alert">
          {al.shortage.label.replace("（今月）", "")}に資金が足りなくなる見込みです（月末の残高 {yen(al.shortage.closing)}）。入金の前倒し・支払いの調整・借入などを早めに検討してください。
        </div>
      ) : al.belowSafety ? (
        <div className="alert warn" role="status">
          {al.belowSafety.label.replace("（今月）", "")}に残高が安全の目安（1か月分の支出 {yen(f.cash.safety)}）を下回る見込みです（{yen(al.belowSafety.closing)}）。
        </div>
      ) : (
        <div className="alert ok" role="status">この先{rows.length}か月は、残高が安全の目安（1か月分の支出）を下回らない見込みです。</div>
      )}
      {changed && <div className="alert warn" role="status">「もしも」の条件を入れた予測を表示しています。<Link href="/forecast">元に戻す</Link></div>}
      {f.cash.basis === "bank" && bk && bk.pendingCount > 0 && <div className="alert warn" role="status">帳簿に未処理の銀行明細が {bk.pendingCount} 件あります。入金済みの請求書がまだ「入金待ち」として予測に入っている可能性があります。<Link href="/bank">銀行明細で消込む</Link></div>}

      <div className="kpis">
        <div className="kpi"><div className="l">今の現金・預金</div><div className="v">{yen(f.cash.openingCash)}</div><div className="s">{f.cash.basis === "bank" && bk ? <>銀行残高の合計{bk.at ? `（${ymd(bk.at)}時点）` : ""}・帳簿は {yen(f.cash.bookCash)}　<Link href={`/forecast?${new URLSearchParams({ ...Object.fromEntries(Object.entries(q).filter(([, v]) => v) as [string, string][]), basis: "book" })}`}>帳簿で予測</Link></> : <>会計帳簿の「現金預金」の残高{bk && <>　<Link href="/forecast">銀行残高で予測</Link></>}{!bk && <>　<Link href="/bank">銀行明細を取り込む</Link></>}</>}</div></div>
        <div className="kpi"><div className="l">今月の売上見込み（税抜）</div><div className="v">{yen(cur.value)}</div><div className="s">きょうまでの実績 {yen(f.actualThisMonth)}</div></div>
        <div className="kpi"><div className="l">来月の売上予測（税抜）</div><div className="v">{yen(next.value)}</div><div className="s">80%の確率で {yen(next.low)}〜{yen(next.high)}</div></div>
        <div className="kpi"><div className="l">いちばん少なくなる残高</div><div className={`v ${al.min && al.min.closing < 0 ? "down" : ""}`}>{al.min ? yen(al.min.closing) : "-"}</div><div className="s">{al.min?.label.replace("（今月）", "")}末の見込み</div></div>
      </div>

      <section className="card" style={{ marginBottom: 16 }}>
        <h2>売上の予測（月別・税抜・請求書とレジの合計）</h2>
        <div className="legend" aria-hidden="true"><span><i className="act" />実績</span><span><i className="fc" />予測</span><span><i className="rng" />予測の幅（80%の確率でこの間）</span></div>
        <div className="fwrap"><SalesChart bars={bars} /></div>
        <p className="small mut" style={{ margin: "8px 0 0" }}>{METHOD_NOTE[f.sales.method]}（使った実績 {f.sales.monthsUsed}か月）{sc.salesPct ? ` 売上を${sc.salesPct > 0 ? "+" : ""}${sc.salesPct}%した場合の数字です。` : ""}</p>
        <details style={{ marginTop: 8 }}>
          <summary style={{ cursor: "pointer" }}>数字の表で見る</summary>
          <div className="tbl" style={{ marginTop: 8 }}>
            <table>
              <thead><tr><th>月</th><th className="r">予測</th><th className="r">少なめの場合</th><th className="r">多めの場合</th></tr></thead>
              <tbody>{f.sales.rows.map((r) => <tr key={r.key}><td>{r.key}</td><td className="r">{yen(r.value)}</td><td className="r">{yen(r.low)}</td><td className="r">{yen(r.high)}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h2>資金繰りの見通し（月末の残高・税込）</h2>
        <div className="fwrap"><CashChart points={cashPoints} safety={f.cash.safety} /></div>
        <div className="tbl cf" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th></th>{rows.map((r) => <th key={r.key} className="r">{r.label}</th>)}</tr></thead>
            <tbody>
              {line("月初の残高", rows.map((r) => r.opening), "tot")}
              <tr className="sec"><td colSpan={rows.length + 1}>入ってくるお金</td></tr>
              {line("請求済みの入金（売掛金）", rows.map((r) => r.inflows.receivables))}
              {line("受注・請求書の下書き", rows.map((r) => r.inflows.pipeline))}
              {line("予測売上からの入金", rows.map((r) => r.inflows.forecastSales))}
              {line("借入・その他の入金", rows.map((r) => r.inflows.other))}
              {line("入金の合計", rows.map((r) => r.totalIn), "tot")}
              <tr className="sec"><td colSpan={rows.length + 1}>出ていくお金</td></tr>
              {line("仕入先への支払い（発注済み）", rows.map((r) => r.outflows.payables))}
              {line("予測売上に必要な仕入", rows.map((r) => r.outflows.purchases))}
              {line("給与・社会保険料", rows.map((r) => r.outflows.payroll))}
              {line("賞与", rows.map((r) => r.outflows.bonus))}
              {line("家賃・光熱費などの固定費", rows.map((r) => r.outflows.fixed))}
              {line("設備投資・その他の支出", rows.map((r) => r.outflows.other))}
              {line("出金の合計", rows.map((r) => r.totalOut), "tot")}
              {line("月末の残高", rows.map((r) => r.closing), "tot")}
            </tbody>
          </table>
        </div>
        <p className="small mut" style={{ margin: "8px 0 0" }}>今月の列は、きょう以降の入出金だけです。消費税・法人税などの納税と、借入金の返済は含みません（必要なら「もしも」の支出に入れてください）。</p>
      </section>

      <div className="grid" style={{ marginBottom: 16 }}>
        <section className="card">
          <h2>「もしも」で試す</h2>
          <form className="form" method="get">
            <div className="cols">
              <label className="f">売上の増減（%）<small>例：-20 で2割減</small><input type="number" name="sales" min={-90} max={200} step={1} defaultValue={sc.salesPct || ""} placeholder="0" /></label>
              <label className="f">入金の遅れ（日）<small>取引先の支払いが遅れたら</small><input type="number" name="delay" min={0} max={180} step={1} defaultValue={sc.delayDays || ""} placeholder="0" /></label>
            </div>
            <div className="cols">
              <label className="f">設備投資などの支出（円）<input type="number" name="out" min={0} step={10000} defaultValue={sc.extraOut || ""} placeholder="0" /></label>
              <label className="f">支出する月<select name="outm" defaultValue={sc.extraOutMonth}>{f.months.map((m, i) => <option key={m.key} value={i}>{m.label}</option>)}</select></label>
            </div>
            <div className="cols">
              <label className="f">借入・その他の入金（円）<input type="number" name="in" min={0} step={10000} defaultValue={sc.extraIn || ""} placeholder="0" /></label>
              <label className="f">入金する月<select name="inm" defaultValue={sc.extraInMonth}>{f.months.map((m, i) => <option key={m.key} value={i}>{m.label}</option>)}</select></label>
            </div>
            <label className="f">固定費の月額（円）<small>空欄なら実績の平均（{yen(a.fixedActual)}）</small><input type="number" name="fixed" min={0} step={10000} defaultValue={sc.fixed ?? ""} placeholder={String(a.fixedActual)} /></label>
            <div className="actions"><button className="btn pri">この条件で予測する</button>{changed && <Link className="btn" href="/forecast">元に戻す</Link>}</div>
          </form>
        </section>
        <section className="card">
          <h2>予測の前提</h2>
          <ul className="list">
            <li><span>請求書の発行から入金までの平均</span><b className="nw">{a.collectDays}日{sc.delayDays ? `＋${sc.delayDays}日` : ""}</b></li>
            <li><span>売上のうちレジ（その場で入金）の割合</span><b className="nw">{a.posShare}%</b></li>
            <li><span>売上原価率（仕入は翌月払いとして計算）</span><b className="nw">{a.costRatio}%</b></li>
            <li><span>給与・社会保険料（毎月{a.payDay}日）<br /><small className="mut">{a.payrollBasis}</small></span><b className="nw">{yen(a.payrollMonthly)}</b></li>
            <li><span>固定費（家賃・光熱費・通信費・消耗品・雑費）</span><b className="nw">{yen(a.fixedMonthly)}</b></li>
            <li><span>期限を過ぎた未入金（今月に回収できる前提）</span><b className={`nw ${a.overdue ? "down" : ""}`}>{yen(a.overdue)}</b></li>
            <li><span>受注・請求書の下書き（税抜）</span><b className="nw">{yen(a.pipelineSubtotal)}</b></li>
          </ul>
          {a.overdue > 0 && <p className="small" style={{ margin: "8px 0 0" }}><Link href="/invoices">期限切れの請求書を確認する</Link>・<Link href="/ai/mail">入金のお願いメールを作る</Link></p>}
        </section>
      </div>

      <ForecastAi enabled={await aiEnabled()} query={new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]).toString()} />
    </>
  );
}
