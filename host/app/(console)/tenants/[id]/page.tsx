import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOp } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, hm, todayStr, parseYmd, ymd, yen } from "@/lib/format";
import { billLines, buildPayload, EFF_LABEL, effective, featureLabel } from "@/lib/contract";
import { withContract } from "@/lib/ops";
import { getSetting } from "@/lib/setting";
import { issueKey, updateContract, updateTenant } from "@/app/actions/tenants";
import { CopyButton } from "@/components/CopyButton";
import { TenantFields } from "@/components/TenantFields";
import { Badge, BillBadge, Msg, one, TICKET_LABEL, Top, type SP } from "@/components/ui";

export const metadata = { title: "契約企業" };

export default async function TenantPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const s = await requireOp(), admin = s.role === "ADMIN";
  const { id } = await params, sp = await searchParams;
  const [t, plans, options, st] = await Promise.all([
    db.tenant.findUnique({ where: { id }, include: { ...withContract, usages: { orderBy: { date: "desc" }, take: 14 }, bills: { orderBy: { createdAt: "desc" }, take: 12 }, tickets: { orderBy: { createdAt: "desc" }, take: 10 } } }),
    db.plan.findMany({ orderBy: { sort: "asc" } }), db.option.findMany({ orderBy: { sort: "asc" } }), getSetting(),
  ]);
  if (!t) notFound();
  const eff = effective(t), u = t.usages[0], lim = buildPayload(t, addDays(new Date(), 1), st);
  const { lines, missing } = billLines(t);
  const env = t.licKey && [`LICENSE_PUBLIC_KEY=${st.publicKey}`, `LICENSE_KEY=${t.licKey}`, ...(st.publicUrl ? [`LICENSE_HOST_URL=${st.publicUrl}`] : [])].join("\n");
  const today = parseYmd(todayStr());
  const until = t.status === "TRIAL" && t.trialEnd ? t.trialEnd : t.endDate ?? addDays(today, 365);
  const rows: [string, number | undefined, number | null | undefined][] = [["会社アカウント", u?.admins, lim.limits.admins], ["従業員", u?.employees, lim.limits.employees], ["倉庫・店舗", u?.warehouses, lim.limits.warehouses], ["AIの利用（今月）", u?.aiCalls, lim.limits.ai], ["顧客", u?.customers, undefined], ["請求書（今月）", u?.invoices, undefined], ["レジ会計（今月）", u?.posSales, undefined]];
  return (
    <>
      <Top title={t.name} lead={`${t.code}・${ymd(t.createdAt)} 登録`}><Badge tone={EFF_LABEL[eff].tone}>{EFF_LABEL[eff].label}</Badge></Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="stack">
        <div className="grid">
          <section className="card"><h2>契約</h2>
            <dl className="dl">
              <dt>プラン</dt><dd>{t.plan.name}{t.options.map((o) => `＋${o.option.name}${o.qty > 1 ? `×${o.qty}` : ""}`).join("")}</dd>
              <dt>支払い</dt><dd>{t.cycle === "YEARLY" ? "年払い" : "月払い"}：{missing.length ? <span className="down">料金が未設定（{missing.join("・")}）</span> : `${yen(lines.reduce((a, l) => a + l.qty * l.unitPrice, 0))}（税抜）`}</dd>
              <dt>お試し</dt><dd>{t.trialEnd ? `${ymd(t.trialEnd)} まで` : "-"}</dd>
              <dt>課金の開始</dt><dd>{t.billFrom ? ymd(t.billFrom) : "-"}</dd>
              <dt>解約日</dt><dd>{t.endDate ? ymd(t.endDate) : "-"}</dd>
              <dt>使える機能</dt><dd>顧客・受注・請求・会計、{lim.features.map(featureLabel).join("、")}</dd>
            </dl>
          </section>
          <section className="card"><h2>利用状況</h2>
            <p className="small mut" style={{ marginTop: 0 }}>{t.lastSeenAt ? `最後の連絡 ${ymd(t.lastSeenAt)} ${hm(t.lastSeenAt)}・版 ${t.appVersion}` : "お客さまのAI総務からの連絡はまだありません。"}</p>
            {u && <ul className="list">{rows.map(([l, n, max]) => <li key={l}><span>{l}</span><span className="nw"><b className={max != null && (n ?? 0) > max ? "down" : ""}>{(n ?? 0).toLocaleString()}</b>{max !== undefined && <span className="mut small"> ／ {max === null ? "制限なし" : max}</span>}</span></li>)}</ul>}
          </section>
        </div>
        {admin && <section className="card"><details open={one(sp.edit) === "1" || eff === "TRIAL_OVER"}><summary>契約を変更する</summary>
          <form action={updateContract.bind(null, t.id)} className="form" style={{ marginTop: 12, maxWidth: 860 }}>
            <div className="cols">
              <label className="f">状態<select name="status" defaultValue={t.status}><option value="TRIAL">お試し</option><option value="ACTIVE">契約中</option><option value="SUSPENDED">停止（見るだけにする）</option></select></label>
              <label className="f">プラン<select name="planId" defaultValue={t.planId}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label className="f">支払い<select name="cycle" defaultValue={t.cycle}><option value="MONTHLY">月払い</option><option value="YEARLY">年払い</option></select></label>
            </div>
            <div className="cols">
              <label className="f">お試しの終了日<input type="date" name="trialEnd" defaultValue={t.trialEnd ? ymd(t.trialEnd) : ""} /></label>
              <label className="f">課金の開始日<input type="date" name="billFrom" defaultValue={t.billFrom ? ymd(t.billFrom) : ""} /></label>
              <label className="f">解約日<input type="date" name="endDate" defaultValue={t.endDate ? ymd(t.endDate) : ""} /></label>
            </div>
            <label className="f" style={{ maxWidth: 420 }}>個別の基本料金（税抜）<small>空欄ならプランの料金。月払いは1か月分、年払いは1年分</small><input name="priceOverride" inputMode="numeric" defaultValue={t.priceOverride ?? ""} /></label>
            <div><b>オプションの数</b><div className="cols" style={{ marginTop: 8 }}>{options.map((o) => <label className="f" key={o.id}>{o.name}<input type="number" min={0} max={1000} name={`opt_${o.id}`} defaultValue={t.options.find((x) => x.optionId === o.id)?.qty ?? 0} /></label>)}</div></div>
            <div><button className="btn pri">契約を保存する</button></div>
          </form></details></section>}
        <section className="card"><h2>ライセンスキー</h2>
          {env ? <>
            <p style={{ marginTop: 0 }}>{ymd(t.licIssuedAt!)} 発行・有効期限 {ymd(addDays(t.licExpiresAt!, -1))}{st.publicUrl ? "（通信できるお客さまは自動で延長）" : ""}</p>
            <p className="small mut">お客さまのAI総務のフォルダにある <code>.env</code> の最後に、次の行を貼り付けて保存し、起動し直してもらいます。{!st.publicUrl && "このシステムのURLが未設定なので、AI総務は通信せず、期限の前にキーを渡し直す必要があります。"}</p>
            <code className="key">{env}</code>
            <div style={{ marginTop: 8 }}><CopyButton text={env} label="この内容をコピー" /></div>
          </> : <p className="mut" style={{ marginTop: 0 }}>まだ発行していません。</p>}
          {admin && (eff === "TRIAL" || eff === "ACTIVE") && <form action={issueKey.bind(null, t.id)} className="inline" style={{ marginTop: 16, maxWidth: 720 }}>
            <label className="f">有効期限<input type="date" name="until" defaultValue={ymd(until)} required /></label>
            {t.licKey && <label className="check"><input type="checkbox" name="invalidate" />前のキーを使えなくする</label>}
            <button className="btn pri">{t.licKey ? "発行し直す" : "発行する"}</button>
          </form>}
        </section>
        <div className="grid">
          {admin && <section className="card"><h2>請求</h2>
            {t.bills.length ? <ul className="list">{t.bills.map((b) => <li key={b.id}><Link href={`/billing/${b.id}`}>{b.title}</Link><span className="nw">{yen(b.total)} <BillBadge s={b.status} due={b.dueDate} /></span></li>)}</ul> : <p className="mut">請求書はまだありません。</p>}
          </section>}
          <section className="card"><h2>問い合わせ</h2>
            {t.tickets.length ? <ul className="list">{t.tickets.map((k) => <li key={k.id}><Link href={`/tickets/${k.id}`}>{k.title}</Link><Badge tone={TICKET_LABEL[k.status][1]}>{TICKET_LABEL[k.status][0]}</Badge></li>)}</ul> : <p className="mut">記録はありません。</p>}
            <p style={{ marginBottom: 0 }}><Link href={`/tickets?tenant=${t.id}`}>問い合わせを記録する</Link></p>
          </section>
        </div>
        {t.usages.length > 1 && <section className="card"><details><summary>日ごとの利用状況（直近14回）</summary><div className="tbl" style={{ marginTop: 12 }}><table>
          <thead><tr><th>日付</th><th className="r">会社アカウント</th><th className="r">従業員</th><th className="r">顧客</th><th className="r">請求書</th><th className="r">レジ会計</th><th className="r">AI</th></tr></thead>
          <tbody>{t.usages.map((x) => <tr key={x.id}><td>{x.date}</td><td className="r">{x.admins}</td><td className="r">{x.employees}</td><td className="r">{x.customers}</td><td className="r">{x.invoices}</td><td className="r">{x.posSales}</td><td className="r">{x.aiCalls}</td></tr>)}</tbody></table></div></details></section>}
        <section className="card"><details><summary>会社の情報を変更する</summary>
          <form action={updateTenant.bind(null, t.id)} className="form" style={{ marginTop: 12 }}><TenantFields v={t} /><div><button className="btn pri">保存する</button></div></form>
        </details>
          <dl className="dl" style={{ marginTop: 8 }}><dt>担当者</dt><dd>{t.contactName || "-"}</dd><dt>メール</dt><dd>{t.email || "-"}</dd><dt>電話</dt><dd>{t.phone || "-"}</dd><dt>住所</dt><dd>{t.address || "-"}</dd><dt>メモ</dt><dd className="pre">{t.memo || "-"}</dd></dl>
        </section>
      </div>
    </>
  );
}
