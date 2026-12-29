import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { ACC } from "@/lib/accounts";
import { db } from "@/lib/db";
import { hm, lastMonths, ymd, yen } from "@/lib/format";
import { payConfig } from "@/lib/pay/client";
import { payClose, payConnect, payDisconnect, payPostReview, paySettings, paySync } from "@/app/actions/payments";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "オンライン決済" };
export const dynamic = "force-dynamic";
const LEAD = "請求書とレジの支払いを、お客さまのスマホやパソコンからカードなどで受け取ります。入金の消込・手数料・銀行への振込まで自動で仕訳します。";

function Setup() {
  return (
    <div className="card" style={{ maxWidth: 860 }}>
      <h2>はじめに：Stripe のキーを用意します（最初の1回だけ）</h2>
      <ol style={{ lineHeight: 1.9, paddingLeft: 20 }}>
        <li><a href="https://dashboard.stripe.com/register" target="_blank" rel="noreferrer">Stripe</a> でアカウントを作ります。最初は<b>テスト環境</b>で、本当のお金を動かさずに試せます。</li>
        <li>管理画面の <b>開発者 → APIキー → 制限付きのキーを作成</b> で、次の権限だけを付けたキーを作ります。<br /><b>書き込み</b>：Payment Links、Checkout Sessions、Products、Prices　<b>読み取り</b>：PaymentIntents、Charges and Refunds、Balance（残高・残高取引）、Payouts</li>
        <li>AI総務のフォルダの <code>.env</code> ファイルに次のように書き足します（チャットやメールには貼らないでください）。</li>
      </ol>
      <pre className="card" style={{ background: "var(--soft)", overflowX: "auto", margin: "8px 0 12px" }}>STRIPE_SECRET_KEY=rk_test_から始まるキー</pre>
      <ol start={4} style={{ lineHeight: 1.9, paddingLeft: 20 }}>
        <li>AI総務を閉じて、もう一度起動します。この画面に「接続する」ボタンが出れば準備完了です。</li>
        <li>試し終わったら、Stripe で本番の利用申請をして、キーを <code>rk_live_</code> で始まるものに入れ替えます。</li>
      </ol>
      <p className="small mut">カード番号は Stripe の画面に入力され、AI総務は受け取りも保存もしません。返金と口座の変更は、Stripe の管理画面で行います。</p>
    </div>
  );
}

const STATUS: Record<string, [string, string]> = { OPEN: ["支払い待ち", "warn"], WAITING: ["コンビニ支払い待ち", "warn"], PAID: ["支払い済み", "ok"], REFUNDED: ["返金済み", "ng"], CLOSED: ["受付終了", ""] };

export default async function PaymentsPage({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const cfg = payConfig();
  const g = await db.payGateway.findUnique({ where: { companyId: s.cid } });
  const live = !!cfg && !!g && g.livemode === cfg.livemode;
  const month = lastMonths(1)[0];
  const [pays, txns, review, accts, bal, sum] = await Promise.all([
    db.onlinePayment.findMany({ where: { companyId: s.cid }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.payTxn.findMany({ where: { companyId: s.cid }, orderBy: { at: "desc" }, take: 50 }),
    db.payTxn.findMany({ where: { companyId: s.cid, status: "REVIEW" }, orderBy: { at: "asc" }, take: 50 }),
    db.account.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" } }),
    db.journalLine.aggregate({ _sum: { debit: true, credit: true }, where: { entry: { companyId: s.cid }, account: { code: ACC.gateway } } }),
    db.onlinePayment.aggregate({ _sum: { amount: true, refunded: true }, _count: true, where: { companyId: s.cid, paidAt: { gte: month.from, lt: month.to } } }),
  ]);
  if (!cfg && !pays.length) return (<><Top title="オンライン決済" lead={LEAD} /><Msg ok={one(sp.ok)} error={one(sp.error)} /><Setup /></>);

  const [invs, sales] = await Promise.all([
    db.invoice.findMany({ where: { companyId: s.cid, id: { in: pays.flatMap((p) => p.invoiceId ?? []) } }, select: { id: true, number: true, customer: { select: { name: true } } } }),
    db.posSale.findMany({ where: { companyId: s.cid, id: { in: pays.flatMap((p) => p.posSaleId ?? []) } }, select: { id: true, number: true } }),
  ]);
  const inv = new Map(invs.map((i) => [i.id, i])), sale = new Map(sales.map((x) => [x.id, x]));
  const fees = txns.filter((t) => t.at >= month.from).reduce((a, t) => a + t.fee, 0);
  const auto = Number(process.env.PAY_AUTO_SYNC_MINUTES ?? 5);

  return (
    <>
      <Top title="オンライン決済" lead={LEAD}>
        {cfg && !live && <form action={payConnect}><button className="btn pri">{g ? "新しいキーで接続し直す" : "接続する"}</button></form>}
        {live && <form action={paySync}><button className="btn pri">今すぐ確認</button></form>}
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      {!cfg && <Setup />}
      {cfg && !g && <div className="card" style={{ marginBottom: 16 }}>キーは設定済みです（{cfg.env}）。右上の「接続する」を押してください。接続した時点からの支払いを記帳します。</div>}
      {cfg && g && !live && <div className="alert ng" role="alert">キーが{g.livemode ? "本番用" : "テスト用"}から{cfg.livemode ? "本番用" : "テスト用"}に変わりました。右上の「新しいキーで接続し直す」を押すと使えるようになります。</div>}
      {live && !g.livemode && <div className="alert" style={{ background: "var(--warn-l)", color: "var(--warn)" }}>テスト用のキーでつながっています。本当のお金は動きませんが、仕訳は【テスト】の印を付けて帳簿に入ります。サンプルの会社で試すことをおすすめします。</div>}
      {live && g.lastError && <div className="alert ng" role="alert">前回の自動確認でエラーがありました：{g.lastError}</div>}

      <div className="kpis">
        <div className="kpi"><div className="l">これから振り込まれるお金</div><div className="v">{yen((bal._sum.debit ?? 0) - (bal._sum.credit ?? 0))}</div><div className="s">手数料を引いた後（帳簿の未収入金）</div></div>
        <div className="kpi"><div className="l">今月の支払い</div><div className="v">{yen((sum._sum.amount ?? 0) - (sum._sum.refunded ?? 0))}</div><div className="s">{sum._count}件（返金を引いた額）</div></div>
        <div className="kpi"><div className="l">今月の手数料</div><div className="v">{yen(fees)}</div><div className="s">消費税を含む・直近50件まで</div></div>
        <div className="kpi"><div className="l">接続</div><div className="v" style={{ fontSize: 22 }}>{live ? `Stripe（${cfg.env}）` : "未接続"}</div><div className="s">{live ? `${g.lastSyncAt ? `最後の確認 ${ymd(g.lastSyncAt).slice(5)} ${hm(g.lastSyncAt)}・` : ""}${auto > 0 ? `起動中は${auto}分ごとに自動確認` : "自動確認はオフ"}` : ""}</div></div>
      </div>

      {review.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h2>確認が必要な入出金（{review.length}件）</h2>
          <p className="small mut" style={{ marginTop: 0 }}>AI総務のリンク以外で受けた支払いや、カード会社からの異議申し立てなどです。勘定科目を選んで仕訳してください。手数料は自動で分けます。</p>
          {review.map((t) => (
            <form key={t.id} action={payPostReview.bind(null, t.id)} className="inline" style={{ borderTop: "1px solid var(--line)", padding: "12px 0" }}>
              <div><b>{yen(t.amount)}</b> <span className="small mut">{ymd(t.at)}</span><div className="small">{t.note}{t.fee ? `（手数料 ${yen(t.fee)}）` : ""}</div></div>
              <label className="f">勘定科目<select name="code" required defaultValue=""><option value="" disabled>選んでください</option>{accts.filter((a) => a.code !== ACC.gateway).map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select></label>
              <label className="f">消費税<select name="tax" defaultValue=""><option value="">なし</option><option value="10">10%込み</option><option value="8">8%込み（軽減）</option></select></label>
              <button className="btn pri">仕訳する</button>
            </form>
          ))}
        </div>
      )}

      <h2>支払いの一覧</h2>
      <div className="tbl" style={{ marginBottom: 24 }}>
        {pays.length ? (
          <table>
            <thead><tr><th>作成日</th><th>内容</th><th>状態</th><th>方法</th><th className="r">金額</th><th></th></tr></thead>
            <tbody>
              {pays.map((p) => {
                const i = p.invoiceId ? inv.get(p.invoiceId) : null, r = p.posSaleId ? sale.get(p.posSaleId) : null;
                const [label, tone] = STATUS[p.status];
                return (
                  <tr key={p.id}>
                    <td className="nw">{ymd(p.createdAt)}</td>
                    <td>{i ? <><Link href={`/invoices/${i.id}`}>{i.number}</Link> {i.customer.name}</> : r ? <Link href={`/pos/receipt/${r.id}`}>レジ {r.number}</Link> : "レジ会計"}{!p.livemode && <> <Badge>テスト</Badge></>}{p.excess > 0 && <div className="small" style={{ color: "var(--ng)" }}>二重の支払いの可能性：{yen(p.excess)} を預り金にしました。お客さまに確認し、必要なら Stripe で返金してください。</div>}</td>
                    <td><Badge tone={tone}>{label}</Badge>{p.refunded > 0 && p.status === "PAID" && <div className="small">一部返金 {yen(p.refunded)}</div>}</td>
                    <td>{p.method ?? "—"}</td>
                    <td className="r">{yen(p.amount)}</td>
                    <td className="r">{live && p.status === "OPEN" && p.linkId && <form action={payClose.bind(null, p.id, null)}><button className="btn sm">受付を止める</button></form>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <div className="empty">まだありません。発行済みの<Link href="/invoices">請求書</Link>を開いて「支払いリンクを作る」か、<Link href="/pos">レジ</Link>で「スマホ決済」を選んでください。</div>}
      </div>

      {txns.length > 0 && (
        <details className="card" style={{ marginBottom: 16 }}>
          <summary><b>手数料・返金・振込の記録</b><span className="small mut">（Stripe の残高の動き、直近{txns.length}件）</span></summary>
          <ul className="list" style={{ marginTop: 8 }}>
            {txns.map((t) => <li key={t.id}><span>{ymd(t.at)}　{t.note} {t.status === "PENDING" && <Badge tone="warn">着金待ち</Badge>}{t.status === "REVIEW" && <Badge tone="ng">要確認</Badge>}</span><span className="nw">{yen(t.amount)}{t.fee ? <span className="small mut">（手数料 {yen(t.fee)}）</span> : null}</span></li>)}
          </ul>
        </details>
      )}

      {live && (
        <form action={paySettings} className="card form" style={{ maxWidth: 860, marginBottom: 16 }}>
          <h2 style={{ margin: 0 }}>受け付ける支払い方法</h2>
          <div><b>クレジットカード</b> <span className="small mut">いつでも使えます（請求書・レジ）。</span></div>
          <label className="check"><input type="checkbox" name="konbini" defaultChecked={g.konbini} /><b>コンビニ払い（請求書）</b><span className="small mut">120円〜30万円の請求書で選べます。Stripe の管理画面で利用の申し込みが必要です。</span></label>
          <label className="check"><input type="checkbox" name="paypay" defaultChecked={g.paypay} /><b>PayPay（レジ）</b><span className="small mut">個人のお客さま向けです（会社間の支払いには使えない決まりのため、請求書には出しません）。Stripe の管理画面で利用の申し込みが必要です。</span></label>
          <div><button className="btn pri">保存する</button></div>
        </form>
      )}
      {live && <form action={payDisconnect}><button className="btn sm danger">接続を解除</button></form>}
    </>
  );
}
