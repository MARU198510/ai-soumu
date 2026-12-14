import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, ymd } from "@/lib/format";
import { smaregiConfig, type SmCategory } from "@/lib/smaregi/client";
import { categories, getLink } from "@/lib/smaregi/sync";
import { smaregiConnect, smaregiImportProducts, smaregiSaveSettings, smaregiSyncNow } from "@/app/actions/smaregi";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "スマレジ連携" };
export const dynamic = "force-dynamic";

function Setup() {
  return (
    <div className="card" style={{ maxWidth: 860 }}>
      <h2>はじめに：スマレジのキーを用意します（最初の1回だけ）</h2>
      <ol style={{ lineHeight: 1.9, paddingLeft: 20 }}>
        <li>スマレジの<b>管理画面</b>に契約の管理者でログインし、<b>マイページ → 設定 → プラットフォームAPI設定</b> を開きます（プレミアムプラン以上で使えます）。</li>
        <li>自社用のアプリを作り、次の<b>権限（スコープ）</b>にチェックを入れます：店舗の参照、商品の参照・更新、在庫の参照・更新、取引の参照。</li>
        <li>画面に出る <b>契約ID</b>・<b>クライアントID</b>・<b>クライアントシークレット</b> を、AI総務のフォルダの <code>.env</code> ファイルに次のように書き足します（チャットやメールには貼らないでください）。</li>
      </ol>
      <pre className="card" style={{ background: "var(--soft)", overflowX: "auto", margin: "8px 0 12px" }}>{`SMAREGI_CONTRACT_ID=契約ID
SMAREGI_CLIENT_ID=クライアントID
SMAREGI_CLIENT_SECRET=クライアントシークレット`}</pre>
      <ol start={4} style={{ lineHeight: 1.9, paddingLeft: 20 }}>
        <li>AI総務を閉じて、もう一度起動します。この画面に「接続を確認」ボタンが出れば準備完了です。</li>
      </ol>
      <p className="small mut">試しに使う場合は、スマレジ・デベロッパーズで無料のサンドボックス（契約IDが sb_ で始まる）を作ると、本番の売上に影響なく試せます。sb_ で始まる契約IDは自動でサンドボックスにつながります。</p>
    </div>
  );
}

export default async function SmaregiPage({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const cfg = smaregiConfig();
  if (!cfg) return (<><Top title="スマレジ連携" lead="スマレジの店頭の売上を AI総務の売上・在庫・会計に自動で取り込み、AI総務の商品と在庫をスマレジに反映します。" /><Msg ok={one(sp.ok)} error={one(sp.error)} /><Setup /></>);

  const [link, stores, whs, logs] = await Promise.all([
    getLink(s.cid),
    db.smaregiStore.findMany({ where: { companyId: s.cid }, include: { warehouse: true }, orderBy: { storeId: "asc" } }),
    db.warehouse.findMany({ where: { companyId: s.cid }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }),
    db.smaregiSyncLog.findMany({ where: { companyId: s.cid }, orderBy: { at: "desc" }, take: 20 }),
  ]);
  const [linked, total, imported] = await Promise.all([
    db.product.count({ where: { companyId: s.cid, smaregiId: { not: null } } }),
    db.product.count({ where: { companyId: s.cid } }),
    db.posSale.count({ where: { companyId: s.cid, source: "スマレジ" } }),
  ]);
  let cats: SmCategory[] = [];
  let catError = "";
  if (stores.length) {
    try { cats = await categories(); } catch (e) { catError = (e as Error).message; }
  }
  const auto = Number(process.env.SMAREGI_AUTO_SYNC_MINUTES ?? 10);

  return (
    <>
      <Top title="スマレジ連携" lead="スマレジの店頭の売上を AI総務の売上・在庫・会計に取り込み、AI総務の商品と在庫の増減をスマレジに反映します。">
        <form action={smaregiConnect}><button className="btn">接続を確認</button></form>
        {stores.length > 0 && <form action={smaregiSyncNow}><button className="btn pri">今すぐ同期</button></form>}
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />

      <div className="kpis">
        <div className="kpi"><div className="l">接続先</div><div className="v" style={{ fontSize: 22 }}>{cfg.env}</div><div className="s">契約ID {cfg.contractId.slice(0, 4)}…</div></div>
        <div className="kpi"><div className="l">最後の同期</div><div className="v" style={{ fontSize: 22 }}>{link.lastSyncAt ? `${ymd(link.lastSyncAt).slice(5)} ${hm(link.lastSyncAt)}` : "まだ"}</div><div className="s">{auto > 0 ? `AI総務の起動中は${auto}分ごとに自動で同期` : "自動同期はオフ"}</div></div>
        <div className="kpi"><div className="l">スマレジとつながった商品</div><div className="v">{linked} / {total}</div><div className="s">商品コードでひも付け</div></div>
        <div className="kpi"><div className="l">取り込んだ会計</div><div className="v">{imported.toLocaleString()}件</div><div className="s"><Link href="/pos/sales">レジ売上で見る</Link></div></div>
      </div>

      {!stores.length ? (
        <div className="card">キーは設定済みです。右上の「接続を確認」を押すと、スマレジの店舗を読み込みます。</div>
      ) : (
        <form action={smaregiSaveSettings} className="card form" style={{ maxWidth: 860, marginBottom: 16 }}>
          <h2>同期する内容</h2>
          <label className="check"><input type="checkbox" name="importSales" defaultChecked={link.importSales} /><b>売上：スマレジ → AI総務</b><span className="small mut">スマレジの会計を「レジ売上」に取り込み、対応する倉庫の在庫を減らし、売上と売上原価を仕訳します。スマレジで取り消した会計は、こちらも取り消します。</span></label>
          <label className="check"><input type="checkbox" name="pushProducts" defaultChecked={link.pushProducts} /><b>商品：AI総務 → スマレジ</b><span className="small mut">AI総務で登録・変更した商品（コード・名前・税込価格・原価）をスマレジに反映します。同じ商品コードがスマレジにあれば、ひも付けるだけで上書きしません。</span></label>
          <label className="check"><input type="checkbox" name="pushStock" defaultChecked={link.pushStock} /><b>在庫：AI総務 → スマレジ</b><span className="small mut">入荷・棚卸・倉庫間の移動など、AI総務で増減した数をスマレジの在庫に足し引きします（スマレジの販売分は送り返しません）。</span></label>
          <div className="cols">
            <label className="f">売上の取り込み開始日<small>この日より前の会計は取り込みません</small><input type="date" name="importFrom" defaultValue={ymd(link.importFrom)} required /></label>
            <label className="f">新しい商品を登録するスマレジの部門<small>{catError ? `部門を読み込めませんでした：${catError}` : "スマレジでは部門の指定が必須です"}</small>
              <select name="categoryId" defaultValue={link.categoryId ?? ""}>
                <option value="">（選んでください）</option>
                {cats.map((c) => <option key={c.categoryId} value={c.categoryId}>{c.categoryName}</option>)}
                {link.categoryId && !cats.some((c) => c.categoryId === link.categoryId) && <option value={link.categoryId}>部門ID {link.categoryId}</option>}
              </select>
            </label>
          </div>
          <h2 style={{ marginTop: 8 }}>店舗と倉庫の対応</h2>
          <p className="small mut" style={{ margin: 0 }}>スマレジの店舗の売上と在庫を、AI総務のどの倉庫（店舗）で扱うか選びます。「取り込まない」にした店舗は同期しません。</p>
          <div className="tbl">
            <table>
              <thead><tr><th>スマレジの店舗</th><th>AI総務の倉庫</th><th></th></tr></thead>
              <tbody>
                {stores.map((st) => (
                  <tr key={st.id}>
                    <td>{st.storeName} <span className="small mut">（店舗ID {st.storeId}）</span></td>
                    <td>
                      <select name={`wh_${st.storeId}`} defaultValue={st.warehouseId ?? ""}>
                        <option value="">取り込まない</option>
                        {whs.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                      </select>
                    </td>
                    <td>{st.warehouseId && <Link href={`/settings/smaregi/stock?store=${st.storeId}`}>在庫を比べる</Link>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div><button className="btn pri">保存する</button></div>
        </form>
      )}

      {stores.length > 0 && (
        <div className="card" style={{ maxWidth: 860, marginBottom: 16 }}>
          <h2>はじめて連携するとき</h2>
          <ol style={{ lineHeight: 1.9, paddingLeft: 20, margin: 0 }}>
            <li>スマレジにすでに商品がある場合は、先にこちらを押すと、商品コードでひも付け、AI総務にない商品を登録します。<form action={smaregiImportProducts} style={{ display: "inline", marginLeft: 8 }}><button className="btn sm">スマレジの商品を取り込む</button></form></li>
            <li>「今すぐ同期」でAI総務の商品をスマレジへ送ります。</li>
            <li>店舗ごとの「在庫を比べる」で数の違いを確認し、どちらかに合わせます。以後は増減だけが自動で反映されます。</li>
          </ol>
        </div>
      )}

      <div className="card" style={{ maxWidth: 860 }}>
        <h2>同期の記録</h2>
        {logs.length === 0 ? <p className="mut">まだ同期していません。</p> : (
          <ul className="list">
            {logs.map((l) => (
              <li key={l.id} style={{ display: "block" }}>
                <div className="row"><span>{ymd(l.at)} {hm(l.at)} {l.ok ? <Badge tone="ok">成功</Badge> : <Badge tone="ng">問題あり</Badge>}</span></div>
                <div className="small">{l.summary}</div>
                {l.detail && <details className="small mut"><summary>内容を見る</summary><pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>{l.detail}</pre></details>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
