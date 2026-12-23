import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { ymd, yen } from "@/lib/format";
import { DEFAULT_ACCOUNTS } from "@/lib/accounts";
import { ISSUERS } from "@/lib/card/parse";
import { cardKeywords, cardSuggestions, openBills } from "@/lib/card/ops";
import { cardApply, cardApplySure, cardArchive, cardImport, cardSave, cardUndo } from "@/app/actions/card";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "カード明細" };
export const dynamic = "force-dynamic";

const STATUS: Record<string, [string, string]> = { NEW: ["未処理", "warn"], POSTED: ["仕訳済み", "ok"], IGNORED: ["仕訳しない", ""] };
const TABS = [["", "未処理"], ["done", "処理済み"], ["all", "すべて"]] as const;
const ISSUER_OPTS = Object.entries(ISSUERS).map(([k, v]) => [k, v.label] as const);

export default async function CardsPage({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const tab = one(sp.t);
  const cardFilter = one(sp.c);
  const ret = `/cards${tab || cardFilter ? `?${new URLSearchParams({ ...(tab ? { t: tab } : {}), ...(cardFilter ? { c: cardFilter } : {}) })}` : ""}`;
  const where = { companyId: s.cid, ...(cardFilter ? { cardId: cardFilter } : {}), ...(tab === "done" ? { status: { not: "NEW" as const } } : tab === "all" ? {} : { status: "NEW" as const }) };
  const [cards, txns, counts, accts, bills] = await Promise.all([
    db.cardAccount.findMany({ where: { companyId: s.cid }, orderBy: [{ archived: "asc" }, { createdAt: "asc" }], include: { _count: { select: { txns: true } } } }),
    db.cardTxn.findMany({ where, include: { card: { select: { name: true } } }, orderBy: [{ date: tab ? "desc" : "asc" }, { importedAt: "asc" }], take: 300 }),
    db.cardTxn.groupBy({ by: ["cardId"], where: { companyId: s.cid, status: "NEW" }, _count: true }),
    db.account.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" } }),
    openBills(s.cid),
  ]);
  // まだ追加されていない標準の科目（旅費交通費など）も選べるように。仕訳するときに会社の科目に追加される
  const codes = new Set(accts.map((a) => a.code));
  const choices = [...accts, ...DEFAULT_ACCOUNTS.filter((a) => !codes.has(a.code))].filter((a) => a.type === "EXPENSE" || a.type === "ASSET").filter((a) => a.code !== "111" && a.code !== "151").sort((a, b) => a.code.localeCompare(b.code));
  const accName = new Map(choices.map((a) => [a.code, `${a.code} ${a.name}`]));
  const active = cards.filter((c) => !c.archived);
  const pending = new Map(counts.map((c) => [c.cardId, c._count]));
  const totalPending = counts.reduce((a, c) => a + c._count, 0);
  const newTxns = txns.filter((t) => t.status === "NEW");
  const sug = await cardSuggestions(s.cid, newTxns);
  const sure = [...sug.values()].filter((x) => x?.sure).length;
  const upcoming = bills.sort((a, b) => (a.payDate?.getTime() ?? 0) - (b.payDate?.getTime() ?? 0));

  return (
    <>
      <Top title="カード明細" lead="クレジットカードの利用明細（CSV）を取り込み、経費の仕訳をまとめて行います。引落し日には、銀行明細の「カード代金」と請求額を照合します。">
        <Link className="btn" href="/bank">銀行明細</Link>
        {sure > 0 && <form action={cardApplySure}><button className="btn pri">確実な {sure} 件をまとめて処理</button></form>}
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />

      <div className="kpis">
        <div className="kpi"><div className="l">未処理の明細</div><div className="v">{totalPending}件</div><div className="s">うち提案が確実なもの {sure} 件</div></div>
        {upcoming.slice(0, 3).map((b) => (
          <div className="kpi" key={`${b.cardId}${b.payDate?.getTime()}`}><div className="l">{b.cardName} の引落し</div><div className="v" style={{ fontSize: 24 }}>{yen(b.total)}</div><div className="s">{b.payDate ? `${ymd(b.payDate)} 予定` : "引落日不明"}・{b.count} 件・銀行明細で未確認</div></div>
        ))}
      </div>

      <details className="card" open={!cards.length} style={{ marginBottom: 16 }}>
        <summary><b>カード明細のファイルを取り込む</b><span className="small mut">（カード会社の会員サイトからダウンロードした CSV）</span></summary>
        <form action={cardImport} className="form" style={{ marginTop: 12 }}>
          <div className="cols">
            <label className="f">ファイル<input type="file" name="file" accept=".csv,.txt,.tsv,text/csv,text/plain" required /></label>
            <label className="f">取り込むカード
              <select name="cardId" defaultValue={cardFilter || active[0]?.id || ""}>
                {active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                <option value="">＋ 新しいカードとして登録</option>
              </select>
            </label>
            <label className="f">引落日<small>空欄ならファイルやカードの設定から決めます</small><input type="date" name="payDate" /></label>
          </div>
          <div className="cols">
            <label className="f">新しいカードの会社<small>新しく登録する場合だけ（空欄ならファイルから判定）</small>
              <select name="issuer" defaultValue="">
                <option value="">ファイルから判定</option>
                {ISSUER_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="f">新しいカードの名前<input name="newName" placeholder="例：三井住友カード 法人" /></label>
            <label className="f">毎月の引落日<input name="payDay" inputMode="numeric" placeholder="例：10（月末は31）" /></label>
          </div>
          <details className="small">
            <summary>列を指定する（自動で読み取れなかったときだけ）</summary>
            <p className="mut" style={{ margin: "6px 0" }}>左から 1, 2, 3… と数えた列番号を入れます。</p>
            <div className="cols">
              <label className="f">見出しの行<input name="mHeader" inputMode="numeric" placeholder="例：1" /></label>
              <label className="f">利用日の列<input name="mDate" inputMode="numeric" /></label>
              <label className="f">利用店名の列<small>複数なら「2,3」</small><input name="mDesc" /></label>
              <label className="f">利用金額の列<input name="mAmount" inputMode="numeric" /></label>
              <label className="f">今回の支払金額の列<small>分割払いがあるときだけ</small><input name="mPay" inputMode="numeric" /></label>
            </div>
          </details>
          <div><button className="btn pri">取り込む</button> <span className="small mut">同じ明細を2回取り込んでも、二重には登録されません。</span></div>
          <p className="small mut" style={{ margin: 0 }}>
            ダウンロード場所の例：三井住友カード「Vpass → ご利用明細 → CSV」、JCB「MyJCB → カードご利用代金明細 → CSVダウンロード」、楽天カード「楽天e-NAVI → ご利用明細 → CSV」、アメックス「オンライン・サービス → ご利用履歴 → ダウンロード（CSV）」、セゾン「Netアンサー → ご利用明細 → CSV」。
          </p>
        </form>
      </details>

      <nav className="tabs">
        {TABS.map(([k, l]) => <Link key={k} href={`/cards?${new URLSearchParams({ ...(k ? { t: k } : {}), ...(cardFilter ? { c: cardFilter } : {}) })}`} className={tab === k ? "on" : ""}>{l}{k === "" && totalPending ? `（${totalPending}）` : ""}</Link>)}
        {active.length > 1 && active.map((c) => <Link key={c.id} href={`/cards?${new URLSearchParams({ ...(tab ? { t: tab } : {}), ...(cardFilter === c.id ? {} : { c: c.id }) })}`} className={cardFilter === c.id ? "on" : ""}>{c.name}{pending.get(c.id) ? `（${pending.get(c.id)}）` : ""}</Link>)}
      </nav>

      {!txns.length ? (
        <div className="card mut" style={{ marginBottom: 16 }}>{tab ? "明細はありません。" : cards.length ? "未処理の明細はありません。" : "まだカードがありません。上の「カード明細のファイルを取り込む」から始めてください。"}</div>
      ) : (
        <ul className="btx" style={{ marginBottom: 16 }}>
          {txns.map((t) => {
            const top = sug.get(t.id);
            const [st, tone] = STATUS[t.status];
            const refund = t.amount < 0;
            return (
              <li key={t.id} className={t.status === "NEW" ? "" : "done"}>
                <div className="btx-h">
                  <span className="nw">{ymd(t.date)}</span>
                  <span className="small mut nw">{t.card.name}{t.userName ? `・${t.userName}` : ""}</span>
                  <span className="btx-d">{t.merchant}{t.overseas && <> <Badge>海外</Badge></>}</span>
                  <b className={`nw ${refund ? "amt-in" : "amt-out"}`}>{refund ? "返品 " : ""}{yen(Math.abs(t.amount))}</b>
                  {t.payAmount !== t.amount && <span className="small mut nw">今回 {yen(t.payAmount)}</span>}
                  {t.settledBy && <Badge tone="pri">引落し済み</Badge>}
                  <Badge tone={tone}>{st}</Badge>
                </div>
                {t.status !== "NEW" ? (
                  <div className="btx-a">
                    <span className="small mut">{t.note}</span>
                    <form action={cardUndo}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="ret" value={ret} /><button className="btn sm">取り消す</button></form>
                  </div>
                ) : (
                  <>
                    {top ? (
                      <form action={cardApply} className="btx-a">
                        <input type="hidden" name="id" value={t.id} /><input type="hidden" name="ret" value={ret} />
                        <input type="hidden" name="how" value="account" /><input type="hidden" name="code" value={top.accountCode} /><input type="hidden" name="tax" value={top.taxIncluded ? String(top.taxRate ?? 10) : ""} /><input type="hidden" name="remember" value="1" />
                        <span>{top.sure ? <Badge tone="ok">確実</Badge> : <Badge tone="warn">候補</Badge>} <b>{accName.get(top.accountCode) ?? top.accountCode} で仕訳{top.taxIncluded ? `（税込${top.taxRate ?? 10}%）` : ""}</b> <span className="small mut">{top.reason}</span></span>
                        <button className="btn sm pri">この処理で確定</button>
                      </form>
                    ) : <div className="btx-a small mut">提案はありません。下の「ほかの処理」から勘定科目を選んでください（選んだ科目は次から提案します）。</div>}
                    <details className="btx-more" open={!top}>
                      <summary className="small">ほかの処理</summary>
                      <form action={cardApply} className="btx-f">
                        <input type="hidden" name="id" value={t.id} /><input type="hidden" name="ret" value={ret} /><input type="hidden" name="how" value="account" />
                        <label className="f">勘定科目
                          <select name="code" required defaultValue={top?.accountCode ?? ""}>
                            <option value="" disabled>科目を選ぶ</option>
                            {choices.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}
                          </select>
                        </label>
                        <label className="f">摘要<input name="memo" defaultValue={t.merchant} /></label>
                        <label className="f">消費税<select name="tax" defaultValue={(top ? top.taxIncluded : !t.overseas) ? String(top?.taxRate ?? 10) : ""}><option value="">含まない・対象外</option><option value="10">10%を含む</option><option value="8">8%（軽減）を含む</option></select></label>
                        <label className="check small"><input type="checkbox" name="remember" defaultChecked />次から同じ利用先に提案する</label>
                        <button className="btn sm">仕訳する</button>
                      </form>
                      <form action={cardApply} className="btx-f">
                        <input type="hidden" name="id" value={t.id} /><input type="hidden" name="ret" value={ret} /><input type="hidden" name="how" value="ignore" />
                        <label className="f">仕訳しない<small>個人の利用、すでに別の方法で記帳したもの（請求書の読み取りなど）</small><input name="note" placeholder="理由（任意）" /></label>
                        <button className="btn sm">仕訳しない</button>
                      </form>
                    </details>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="card" style={{ maxWidth: 1000 }}>
        <h2>カード</h2>
        <p className="small mut">「銀行明細での表示」は、引落しのときに銀行明細の摘要に出る言葉です。カード会社ごとの一般的な表示は最初から入っているので、合わないときだけ足してください（例：ミツイスミトモカ-ド）。</p>
        {cards.length > 0 && (
          <div className="tbl" style={{ marginBottom: 12 }}>
            <table>
              <thead><tr><th>名前</th><th>カード会社</th><th>引落日</th><th>銀行明細での表示</th><th className="r">明細</th><th></th></tr></thead>
              <tbody>
                {cards.map((c) => (
                  <tr key={c.id} style={c.archived ? { opacity: 0.55 } : undefined}>
                    <td><b>{c.name}</b>{c.last4 && <span className="small mut"> ****{c.last4}</span>}{c.archived && <> <Badge>使わない</Badge></>}</td>
                    <td className="small">{ISSUERS[c.issuer]?.label ?? c.issuer}</td>
                    <td className="small">{c.payDay ? (c.payDay === 31 ? "月末" : `毎月${c.payDay}日`) : "—"}</td>
                    <td className="small">{cardKeywords(c).slice(0, 4).join("、") || "—"}</td>
                    <td className="r"><Link href={`/cards?t=all&c=${c.id}`}>{c._count.txns}件</Link></td>
                    <td className="nw">
                      <details className="small"><summary>変更</summary>
                        <form action={cardSave} className="form" style={{ marginTop: 8, minWidth: 260 }}>
                          <input type="hidden" name="id" value={c.id} />
                          <label className="f">名前<input name="name" defaultValue={c.name} required /></label>
                          <label className="f">カード会社<select name="issuer" defaultValue={c.issuer}>{ISSUER_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                          <label className="f">下4桁<input name="last4" defaultValue={c.last4 ?? ""} inputMode="numeric" /></label>
                          <label className="f">毎月の引落日<small>月末は31</small><input name="payDay" defaultValue={c.payDay ?? ""} inputMode="numeric" /></label>
                          <label className="f">銀行明細での表示（追加）<small>カンマ区切り</small><input name="bankKeyword" defaultValue={c.bankKeyword ?? ""} /></label>
                          <button className="btn sm pri">保存</button>
                        </form>
                      </details>
                      <form action={cardArchive}><input type="hidden" name="id" value={c.id} /><button className="btn sm">{c.archived ? "使う" : "使わない"}</button></form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <details>
          <summary><b>＋ カードを追加</b></summary>
          <form action={cardSave} className="form" style={{ marginTop: 8 }}>
            <div className="cols">
              <label className="f"><span className="req">名前</span><input name="name" required placeholder="例：三井住友カード 法人" /></label>
              <label className="f">カード会社<select name="issuer" defaultValue="smbc">{ISSUER_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            </div>
            <div className="cols">
              <label className="f">下4桁<input name="last4" inputMode="numeric" /></label>
              <label className="f">毎月の引落日<small>空欄ならカード会社のふつうの日</small><input name="payDay" inputMode="numeric" /></label>
              <label className="f">銀行明細での表示（追加）<input name="bankKeyword" /></label>
            </div>
            <div><button className="btn pri">追加する</button></div>
          </form>
        </details>
        <p className="small mut" style={{ marginBottom: 0 }}>カード会社のAPIは登録業者向けのため、明細はファイルで取り込みます。仕訳は「経費／未払金」で登録し、引落しのときに銀行明細で「未払金／現金預金」にします。覚えた仕訳のルールは銀行明細と共通で、「口座と接続の設定」で確認・削除できます。</p>
      </div>
    </>
  );
}
