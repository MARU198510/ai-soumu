import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, ymd, yen } from "@/lib/format";
import { gmoConfig } from "@/lib/bank/gmo";
import { bankArchiveAccount, bankDeleteRule, bankSaveAccount, bankSync } from "@/app/actions/bank";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "口座と接続の設定" };
export const dynamic = "force-dynamic";

export default async function BankSettings({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const cfg = gmoConfig();
  const [accounts, rules, accts, link] = await Promise.all([
    db.bankAccount.findMany({ where: { companyId: s.cid }, orderBy: [{ archived: "asc" }, { createdAt: "asc" }], include: { _count: { select: { txns: true } } } }),
    db.bankRule.findMany({ where: { companyId: s.cid }, orderBy: [{ hits: "desc" }, { createdAt: "desc" }] }),
    db.account.findMany({ where: { companyId: s.cid }, select: { code: true, name: true } }),
    db.bankApiLink.findUnique({ where: { companyId: s.cid } }),
  ]);
  const accName = new Map(accts.map((a) => [a.code, a.name]));

  return (
    <>
      <Top title="口座と接続の設定" lead="取り込む銀行口座、銀行APIとの接続、覚えた仕訳のルールを管理します。">
        <Link className="btn" href="/bank">銀行明細へ</Link>
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />

      <div className="card" style={{ maxWidth: 900, marginBottom: 16 }}>
        <h2>口座</h2>
        {accounts.length > 0 && (
          <div className="tbl" style={{ marginBottom: 12 }}>
            <table>
              <thead><tr><th>名前</th><th>銀行・支店・口座</th><th>取り込み方法</th><th className="r">残高</th><th className="r">明細</th><th></th></tr></thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id} style={a.archived ? { opacity: 0.55 } : undefined}>
                    <td><b>{a.name}</b>{a.archived && <> <Badge>使わない</Badge></>}</td>
                    <td className="small">{[a.bankName, a.branchName, a.kind, a.number].filter(Boolean).join(" ") || "—"}</td>
                    <td className="small">{a.provider === "gmo" ? "GMOあおぞら API" : "明細ファイル"}</td>
                    <td className="r nw">{a.balance !== null ? yen(a.balance) : "—"}<div className="small mut">{a.balanceAt ? ymd(a.balanceAt) : ""}</div></td>
                    <td className="r"><Link href={`/bank?t=all&a=${a.id}`}>{a._count.txns}件</Link></td>
                    <td className="nw">
                      <details className="small"><summary>変更</summary>
                        <form action={bankSaveAccount} className="form" style={{ marginTop: 8, minWidth: 260 }}>
                          <input type="hidden" name="id" value={a.id} />
                          <label className="f">名前<input name="name" defaultValue={a.name} required /></label>
                          <label className="f">銀行名<input name="bankName" defaultValue={a.bankName ?? ""} /></label>
                          <label className="f">支店名<input name="branchName" defaultValue={a.branchName ?? ""} /></label>
                          <label className="f">種類<input name="kind" defaultValue={a.kind ?? ""} placeholder="普通・当座" /></label>
                          <label className="f">口座番号<input name="number" defaultValue={a.number ?? ""} inputMode="numeric" /></label>
                          <label className="f">今の残高<small>明細に残高がない銀行は、ここで手入力できます</small><input name="balance" inputMode="numeric" placeholder={a.balance !== null ? String(a.balance) : ""} /></label>
                          <button className="btn sm pri">保存</button>
                        </form>
                      </details>
                      <form action={bankArchiveAccount}><input type="hidden" name="id" value={a.id} /><button className="btn sm">{a.archived ? "使う" : "使わない"}</button></form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <details open={!accounts.length}>
          <summary><b>＋ 口座を追加</b></summary>
          <form action={bankSaveAccount} className="form" style={{ marginTop: 8 }}>
            <label className="f"><span className="req">名前</span><input name="name" required placeholder="例：〇〇銀行 本店 普通" /></label>
            <div className="cols">
              <label className="f">銀行名<input name="bankName" /></label>
              <label className="f">支店名<input name="branchName" /></label>
            </div>
            <div className="cols">
              <label className="f">種類<input name="kind" placeholder="普通・当座" /></label>
              <label className="f">口座番号<input name="number" inputMode="numeric" /></label>
              <label className="f">今の残高（任意）<input name="balance" inputMode="numeric" /></label>
            </div>
            <div><button className="btn pri">追加する</button></div>
          </form>
        </details>
      </div>

      <div className="card" style={{ maxWidth: 900, marginBottom: 16 }}>
        <h2>銀行APIとの自動接続（GMOあおぞらネット銀行）</h2>
        {!cfg ? (
          <>
            <p>GMOあおぞらネット銀行の法人口座（または個人事業主の口座）なら、明細と残高を自動で取り込めます。自社の口座を自社で見るだけなので、追加の登録は要りません。</p>
            <ol style={{ lineHeight: 1.9, paddingLeft: 20 }}>
              <li>GMOあおぞらネット銀行に API の利用を申し込み、<b>クライアントID</b>と<b>クライアントシークレット</b>を受け取ります。そのとき「リダイレクトURI」に <code>http://localhost:3000/api/bank/gmo/callback</code> を登録します。</li>
              <li>AI総務のフォルダの <code>.env</code> に次を書き足し、AI総務を起動し直します（チャットやメールには貼らないでください）。</li>
            </ol>
            <pre className="card" style={{ background: "var(--soft)", overflowX: "auto" }}>{`GMO_AOZORA_CLIENT_ID=クライアントID
GMO_AOZORA_CLIENT_SECRET=クライアントシークレット`}</pre>
            <p className="small mut">先に試すなら、無料の試し環境「sunabar」で発行したアクセストークンを <code>GMO_AOZORA_ACCESS_TOKEN=…</code> と書くと、本物のお金を使わずに動きを確認できます。</p>
          </>
        ) : (
          <>
            <p>接続先：<b>{cfg.env}</b>（{cfg.mode === "token" ? ".env のアクセストークンで接続" : link ? "銀行の画面で許可済み" : "まだ許可されていません"}）</p>
            {link?.lastSyncAt && <p className="small">最後の取り込み：{ymd(link.lastSyncAt)} {hm(link.lastSyncAt)}。{Number(process.env.BANK_AUTO_SYNC_MINUTES ?? 60) > 0 ? `AI総務の起動中は ${Number(process.env.BANK_AUTO_SYNC_MINUTES ?? 60)} 分ごとに自動で取り込みます。` : "自動の取り込みはオフです。"}</p>}
            {link?.lastError && <div className="alert ng">前回の取り込みで問題がありました：{link.lastError}</div>}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {cfg.mode === "oauth" && <a className="btn" href="/api/bank/gmo/connect">{link ? "もう一度許可する" : "銀行と接続する"}</a>}
              {(cfg.mode === "token" || link) && <form action={bankSync}><button className="btn pri">銀行から取り込む</button></form>}
            </div>
            <p className="small mut">AI総務は残高と入出金明細を読むだけで、振込などお金を動かす操作はしません。</p>
          </>
        )}
        <p className="small mut" style={{ marginBottom: 0 }}>ほかの銀行は、ネットバンキングから明細（CSV または全銀形式）をダウンロードして「銀行明細」で取り込んでください。</p>
      </div>

      <div className="card" style={{ maxWidth: 900 }}>
        <h2>覚えた仕訳のルール</h2>
        <p className="small mut">明細を仕訳したときに「次から同じ摘要に提案する」を選ぶと、ここに追加されます。</p>
        {!rules.length ? <p className="mut">まだありません。</p> : (
          <div className="tbl">
            <table>
              <thead><tr><th>摘要に含まれる言葉</th><th>入出金</th><th>勘定科目</th><th>消費税</th><th className="r">使った回数</th><th></th></tr></thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id}>
                    <td>{r.keyword}</td><td>{r.direction === "in" ? "入金" : "出金"}</td>
                    <td>{r.accountCode} {accName.get(r.accountCode)}</td><td>{r.taxIncluded ? `${r.taxRate}%込み` : "なし"}</td><td className="r">{r.hits}</td>
                    <td><form action={bankDeleteRule}><input type="hidden" name="id" value={r.id} /><button className="btn sm danger">削除</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
