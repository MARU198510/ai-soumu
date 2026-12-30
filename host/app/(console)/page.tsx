import Link from "next/link";
import { requireOp } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, hm, ymd, yen } from "@/lib/format";
import { effective, monthlyValue } from "@/lib/contract";
import { latestRelease, withContract } from "@/lib/ops";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "ホーム" };

export default async function Home({ searchParams }: { searchParams: SP }) {
  const s = await requireOp();
  const sp = await searchParams, now = new Date(), admin = s.role === "ADMIN";
  const [tenants, unpaid, drafts, tickets, rel, unsetPlans] = await Promise.all([
    db.tenant.findMany({ include: withContract, orderBy: { code: "asc" } }),
    db.bill.findMany({ where: { status: "ISSUED" }, include: { tenant: { select: { name: true } } }, orderBy: { dueDate: "asc" } }),
    db.bill.count({ where: { status: "DRAFT" } }),
    db.ticket.findMany({ where: { status: { not: "DONE" } }, include: { tenant: { select: { name: true } } }, orderBy: { createdAt: "asc" }, take: 20 }),
    latestRelease(),
    db.plan.count({ where: { OR: [{ priceMonthly: null }, { priceYearly: null }] } }),
  ]);
  const by = (e: string) => tenants.filter((t) => effective(t, now) === e);
  const active = by("ACTIVE"), trial = by("TRIAL"), live = [...active, ...trial];
  const values = active.map(monthlyValue), mrr = values.reduce<number>((a, v) => a + (v ?? 0), 0), unset = values.filter((v) => v === null).length;
  const overdue = unpaid.filter((b) => addDays(b.dueDate, 1) <= now);
  const todo: { text: string; href: string }[] = [
    ...(admin && unsetPlans ? [{ text: "料金が未設定のプランがあります", href: "/plans" }] : []),
    ...by("TRIAL_OVER").map((t) => ({ text: `${t.name} のお試しが終わりました（${ymd(t.trialEnd!)}）`, href: `/tenants/${t.id}` })),
    ...trial.filter((t) => t.trialEnd! < addDays(now, 7)).map((t) => ({ text: `${t.name} のお試しがもうすぐ終わります（${ymd(t.trialEnd!)}）`, href: `/tenants/${t.id}` })),
    ...live.filter((t) => !t.licKey).map((t) => ({ text: `${t.name} にライセンスキーを発行する`, href: `/tenants/${t.id}` })),
    ...active.filter((t) => t.licExpiresAt && !t.lastSeenAt && t.licExpiresAt < addDays(now, 30)).map((t) => ({ text: `${t.name} のライセンスキーが ${ymd(addDays(t.licExpiresAt!, -1))} で切れます`, href: `/tenants/${t.id}` })),
    ...live.filter((t) => t.lastSeenAt && t.lastSeenAt < addDays(now, -14)).map((t) => ({ text: `${t.name} から14日以上連絡がありません`, href: `/tenants/${t.id}` })),
    ...(admin ? overdue.map((b) => ({ text: `${b.tenant.name} の入金が期限を過ぎています（${yen(b.total)}）`, href: `/billing/${b.id}` })) : []),
    ...(admin && drafts ? [{ text: `請求書の下書きが${drafts}件あります`, href: "/billing?f=DRAFT" }] : []),
  ];
  const versions = Object.entries(live.reduce<Record<string, number>>((a, t) => { const v = t.appVersion ?? "連絡なし"; a[v] = (a[v] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <Top title="ホーム" lead={`${ymd(now)} の状況です。`}><Link className="btn pri" href="/tenants/new">契約企業を登録</Link></Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="kpis">
        <div className="kpi"><div className="l">契約中</div><div className="v">{active.length}社</div><div className="s">停止中 {by("SUSPENDED").length}社・解約済み {by("ENDED").length}社</div></div>
        <div className="kpi"><div className="l">お試し中</div><div className="v">{trial.length}社</div><div className="s">終了して未契約 {by("TRIAL_OVER").length}社</div></div>
        {admin && <div className="kpi"><div className="l">毎月の売上（税抜）</div><div className="v">{yen(mrr)}</div><div className="s">{unset ? <b className="down">料金が未設定 {unset}社</b> : "年払いは12で割って計算"}</div></div>}
        {admin && <div className="kpi"><div className="l">未入金</div><div className="v">{yen(unpaid.reduce((a, b) => a + b.total, 0))}</div><div className="s">{unpaid.length}件のうち期限超過 {overdue.length}件</div></div>}
      </div>
      <div className="grid">
        <section className="card"><h2>やること</h2>
          {todo.length ? <ul className="list">{todo.map((t, i) => <li key={i}><span>{t.text}</span><Link className="nw" href={t.href}>開く</Link></li>)}</ul> : <p className="mut">今やることはありません。</p>}
        </section>
        <section className="card"><h2>対応中の問い合わせ</h2>
          {tickets.length ? <ul className="list">{tickets.map((t) => <li key={t.id}><span><b>{t.tenant.name}</b> {t.title}</span><Link className="nw" href={`/tickets/${t.id}`}>開く</Link></li>)}</ul> : <p className="mut">対応中のものはありません。</p>}
        </section>
        <section className="card"><h2>お客さまが使っている版</h2>
          <p className="mut small" style={{ marginTop: 0 }}>公開中の最新：{rel ? rel.version : "なし"}</p>
          {versions.length ? <ul className="list">{versions.map(([v, n]) => <li key={v}><span>{v}</span><b>{n}社</b></li>)}</ul> : <p className="mut">契約企業がまだありません。</p>}
        </section>
        <section className="card"><h2>最近の連絡</h2>
          {live.some((t) => t.lastSeenAt) ? <ul className="list">{live.filter((t) => t.lastSeenAt).sort((a, b) => +b.lastSeenAt! - +a.lastSeenAt!).slice(0, 8).map((t) => <li key={t.id}><Link href={`/tenants/${t.id}`}>{t.name}</Link><span className="mut small nw">{ymd(t.lastSeenAt!)} {hm(t.lastSeenAt)}</span></li>)}</ul> : <p className="mut">お客さまのAI総務からの連絡はまだありません。</p>}
        </section>
      </div>
    </>
  );
}
