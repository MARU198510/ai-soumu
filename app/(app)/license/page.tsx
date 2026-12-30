import { requireAdmin } from "@/lib/auth";
import { aiCount, getLicense, hostInfo, licenseConfig, usageCounts } from "@/lib/license";
import { FEATURE_LABEL } from "@/lib/license-rules";
import { hm, ymd } from "@/lib/format";
import { APP_VERSION } from "@/lib/version";
import { checkNow } from "@/app/actions/license";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "ライセンス" };

export default async function LicensePage({ searchParams }: { searchParams: SP }) {
  await requireAdmin();
  const sp = await searchParams;
  const [l, h, ai, usage] = await Promise.all([getLicense(), hostInfo(), aiCount(), usageCounts()]);
  const d = l.data, c = licenseConfig();
  const max = (n: number | null, u: string) => (n === null ? "制限なし" : `${n}${u}まで`);
  return (
    <>
      <Top title="ライセンス" lead="ご契約の内容と、新しい版のお知らせです。">{c?.host && <form action={checkNow}><button className="btn">今すぐ確認する</button></form>}</Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="grid">
        <section className="card"><h2>ご契約</h2>
          {l.state === "none" ? <p className="mut">ライセンスキーは設定されていません。すべての機能を使えます。</p> : <ul className="list">
            <li><span>状態</span>{l.state === "ok" ? <Badge tone="ok">{d!.status === "trial" ? "お試し中" : "利用中"}</Badge> : <Badge tone="ng">{l.reason}</Badge>}</li>
            {d && <>
              <li><span>会社名</span><b>{d.name}（{d.code}）</b></li>
              <li><span>プラン</span><b>{d.plan}</b></li>
              <li><span>有効期限</span><span>{ymd(new Date(d.exp - 1))}{d.status === "active" && c?.host ? "（確認のたびに自動で延長）" : ""}</span></li>
              <li><span>会社アカウント</span><span>{usage.admins}名／{max(d.limits.admins, "名")}</span></li>
              <li><span>従業員</span><span>{usage.employees}名／{max(d.limits.employees, "名")}</span></li>
              <li><span>倉庫・店舗</span><span>{usage.warehouses}か所／{max(d.limits.warehouses, "か所")}</span></li>
              <li><span>AIの利用（今月）</span><span>{ai}回／{d.limits.ai}回まで</span></li>
              <li><span className="nw" style={{ flex: "none" }}>使える機能</span><span>顧客・受注・請求・会計、{d.features.map((f) => FEATURE_LABEL[f] ?? f).join("、")}</span></li>
            </>}
          </ul>}
          {h.contact?.name && <p className="small mut">お問い合わせ：{h.contact.name} {h.contact.phone} {h.contact.email}</p>}
        </section>
        <section className="card"><h2>AI総務の版</h2>
          <p style={{ marginTop: 0 }}>お使いの版：<b>{APP_VERSION}</b></p>
          {h.update ? <>
            <p><b>新しい版 {h.update.version} があります。</b> {h.update.required && <Badge tone="ng">重要</Badge>}</p>
            {h.update.notes && <p style={{ whiteSpace: "pre-wrap" }}>{h.update.notes}</p>}
            <a className="btn pri" href="/license/download">新しい版をダウンロード</a>
            <p className="small mut">AI総務の黒い画面を閉じてから、ZIPの中の「ai-soumu」フォルダの中身を、今のフォルダに上書きしてください。設定（.env）とデータはそのまま残ります。次の起動で自動で組み立て直します。</p>
          </> : c?.host && h.checkedAt ? <p className="mut">最新の版です。</p> : null}
          {c && <p className="small mut">{h.checkedAt ? `最後の確認 ${ymd(h.checkedAt)} ${hm(h.checkedAt)}` : c.host ? "まだ確認していません" : "インターネットでの確認は行わない設定です"}{h.lastError && `（${h.lastError}）`}</p>}
          {c?.host && <p className="small mut">確認のときに運営へ送るのは、版の番号と、アカウント・従業員・倉庫・顧客・請求書・レジ会計・AI利用の件数だけです。取引の内容や個人の情報は送りません。</p>}
        </section>
        {h.notices.length > 0 && <section className="card" style={{ gridColumn: "1 / -1" }}><h2>運営からのお知らせ</h2>
          {h.notices.map((n) => <div key={n.id} style={{ marginBottom: 12 }}><b>{n.title}</b> {n.important && <Badge tone="ng">重要</Badge>} <span className="small mut">{ymd(new Date(n.date))}</span><div style={{ whiteSpace: "pre-wrap" }}>{n.body}</div></div>)}
        </section>}
      </div>
    </>
  );
}
