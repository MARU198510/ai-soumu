import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, ymd, yen } from "@/lib/format";
import { gmoConfig } from "@/lib/bank/gmo";
import { loadContext, suggestionsFor } from "@/lib/bank/ops";
import type { Suggestion } from "@/lib/bank/match";
import { bankApply, bankApplySure, bankImport, bankSync, bankUndo } from "@/app/actions/bank";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "銀行明細" };
export const dynamic = "force-dynamic";

const STATUS: Record<string, [string, string]> = { NEW: ["未処理", "warn"], MATCHED: ["入金消込", "ok"], POSTED: ["仕訳済み", "ok"], LINKED: ["記帳済み", "pri"], IGNORED: ["仕訳しない", ""] };
const TABS = [["", "未処理"], ["done", "処理済み"], ["all", "すべて"]] as const;

function Hidden({ s }: { s: Suggestion }) {
  if (s.kind === "invoice") return (<><input type="hidden" name="how" value="invoice" /><input type="hidden" name="invoiceId" value={s.invoiceId} /><input type="hidden" name="fee" value={s.fee} /><input type="hidden" name="rememberPayer" value="1" /></>);
  if (s.kind === "card") return (<><input type="hidden" name="how" value="card" /><input type="hidden" name="cardId" value={s.cardId} /><input type="hidden" name="payDate" value={s.payDate ? s.payDate.toISOString() : ""} /></>);
  if (s.kind === "journal") return (<><input type="hidden" name="how" value="journal" /><input type="hidden" name="journalId" value={s.journalId} /></>);
  if (s.kind === "account") return (<><input type="hidden" name="how" value="account" /><input type="hidden" name="code" value={s.accountCode} /><input type="hidden" name="tax" value={s.taxIncluded ? String(s.taxRate ?? 10) : ""} /><input type="hidden" name="remember" value="1" /></>);
  return <input type="hidden" name="how" value="ignore" />;
}

export default async function BankPage({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const tab = one(sp.t);
  const accFilter = one(sp.a);
  const ret = `/bank${tab || accFilter ? `?${new URLSearchParams({ ...(tab ? { t: tab } : {}), ...(accFilter ? { a: accFilter } : {}) })}` : ""}`;
  const cfg = gmoConfig();
  const where = { companyId: s.cid, ...(accFilter ? { accountId: accFilter } : {}), ...(tab === "done" ? { status: { not: "NEW" as const } } : tab === "all" ? {} : { status: "NEW" as const }) };
  const [accounts, txns, counts, accts, api, cards] = await Promise.all([
    db.bankAccount.findMany({ where: { companyId: s.cid, archived: false }, orderBy: { createdAt: "asc" } }),
    db.bankTxn.findMany({ where, include: { account: { select: { name: true } } }, orderBy: [{ date: tab ? "desc" : "asc" }, { importedAt: "asc" }], take: 200 }),
    db.bankTxn.groupBy({ by: ["accountId"], where: { companyId: s.cid, status: "NEW" }, _count: true }),
    db.account.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" } }),
    db.bankApiLink.findUnique({ where: { companyId: s.cid } }),
    db.cardAccount.findMany({ where: { companyId: s.cid, archived: false }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
  ]);
  const pending = new Map(counts.map((c) => [c.accountId, c._count]));
  const totalPending = counts.reduce((a, c) => a + c._count, 0);
  const newTxns = txns.filter((t) => t.status === "NEW");
  const sug = newTxns.length ? await suggestionsFor(s.cid, newTxns) : new Map<string, Suggestion[]>();
  const ctx = newTxns.length ? await loadContext(s.cid) : null;
  const sure = [...sug.values()].filter((x) => x[0]?.sure).length;
  const accName = new Map(accts.map((a) => [a.code, `${a.code} ${a.name}`]));
  const total = accounts.reduce((a, x) => a + (x.balance ?? 0), 0);
  const label = (x: Suggestion) =>
    x.kind === "invoice" ? `${x.number}（${x.customerName}）に入金消込${x.fee ? `・手数料${x.fee.toLocaleString()}円` : ""}` :
    x.kind === "journal" ? `記帳済みの「${x.memo}」とひも付け` :
    x.kind === "card" ? `${x.cardName} のカード代金の引落し（未払金を支払）${x.payDate ? `・${ymd(x.payDate)}引落分 ${x.count}件 ${yen(x.total)}` : ""}` :
    x.kind === "account" ? `${accName.get(x.accountCode) ?? x.accountCode} で仕訳${x.taxIncluded ? `（税込${x.taxRate ?? 10}%）` : ""}` : "仕訳しない";

  return (
    <>
      <Top title="銀行明細" lead="銀行の入出金明細を取り込み、請求書の入金消込と仕訳をまとめて行います。残高は「売上・資金繰り予測」にも使われます。">
        {cfg && <form action={bankSync}><button className="btn">銀行から取り込む</button></form>}
        <Link className="btn" href="/cards">カード明細</Link>
        <Link className="btn" href="/bank/settings">口座と接続の設定</Link>
        {sure > 0 && <form action={bankApplySure}><button className="btn pri">確実な {sure} 件をまとめて処理</button></form>}
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />

      <div className="kpis">
        <div className="kpi"><div className="l">銀行残高の合計</div><div className="v">{accounts.some((a) => a.balance !== null) ? yen(total) : "—"}</div><div className="s">{accounts.length} 口座{api?.lastSyncAt ? `・API取り込み ${ymd(api.lastSyncAt).slice(5)} ${hm(api.lastSyncAt)}` : ""}</div></div>
        <div className="kpi"><div className="l">未処理の明細</div><div className="v">{totalPending}件</div><div className="s">うち提案が確実なもの {sure} 件</div></div>
        {accounts.slice(0, 2).map((a) => (
          <div className="kpi" key={a.id}><div className="l">{a.name}</div><div className="v" style={{ fontSize: 24 }}>{a.balance !== null ? yen(a.balance) : "残高不明"}</div><div className="s">{a.balanceAt ? `${ymd(a.balanceAt)} 時点` : "明細に残高がありません"}・未処理 {pending.get(a.id) ?? 0} 件</div></div>
        ))}
      </div>

      <details className="card" open={!accounts.length} style={{ marginBottom: 16 }}>
        <summary><b>明細ファイルを取り込む</b><span className="small mut">（ネットバンキングからダウンロードした CSV、または全銀形式の入出金明細）</span></summary>
        <form action={bankImport} className="form" style={{ marginTop: 12 }}>
          <div className="cols">
            <label className="f">ファイル<input type="file" name="file" accept=".csv,.txt,.dat,.tsv,text/csv,text/plain" required /></label>
            <label className="f">取り込む口座
              <select name="accountId" defaultValue={accFilter || accounts[0]?.id || ""}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                <option value="">＋ 新しい口座として登録</option>
              </select>
            </label>
            <label className="f">新しい口座の名前<small>新しく登録する場合だけ（空欄ならファイルの口座番号など）</small><input name="newName" placeholder="例：〇〇銀行 本店 普通" /></label>
          </div>
          <details className="small">
            <summary>列を指定する（自動で読み取れなかったときだけ）</summary>
            <p className="mut" style={{ margin: "6px 0" }}>左から 1, 2, 3… と数えた列番号を入れます。入金と出金が同じ列なら「金額」に入れてください（出金はマイナスの数）。</p>
            <div className="cols">
              <label className="f">見出しの行<input name="mHeader" inputMode="numeric" placeholder="例：1" /></label>
              <label className="f">日付の列<input name="mDate" inputMode="numeric" /></label>
              <label className="f">入金の列<input name="mIn" inputMode="numeric" /></label>
              <label className="f">出金の列<input name="mOut" inputMode="numeric" /></label>
              <label className="f">金額の列<input name="mAmount" inputMode="numeric" /></label>
              <label className="f">摘要の列<small>複数なら「3,4」</small><input name="mDesc" /></label>
              <label className="f">残高の列<input name="mBalance" inputMode="numeric" /></label>
            </div>
          </details>
          <div><button className="btn pri">取り込む</button> <span className="small mut">同じ明細を2回取り込んでも、二重には登録されません。</span></div>
        </form>
      </details>

      <nav className="tabs">
        {TABS.map(([k, l]) => <Link key={k} href={`/bank?${new URLSearchParams({ ...(k ? { t: k } : {}), ...(accFilter ? { a: accFilter } : {}) })}`} className={tab === k ? "on" : ""}>{l}{k === "" && totalPending ? `（${totalPending}）` : ""}</Link>)}
        {accounts.length > 1 && accounts.map((a) => <Link key={a.id} href={`/bank?${new URLSearchParams({ ...(tab ? { t: tab } : {}), ...(accFilter === a.id ? {} : { a: a.id }) })}`} className={accFilter === a.id ? "on" : ""}>{a.name}</Link>)}
      </nav>

      {!txns.length ? (
        <div className="card mut">{tab ? "明細はありません。" : accounts.length ? "未処理の明細はありません。" : "まだ口座がありません。上の「明細ファイルを取り込む」から始めるか、「口座と接続の設定」で口座を登録してください。"}</div>
      ) : (
        <ul className="btx">
          {txns.map((t) => {
            const list = sug.get(t.id) ?? [];
            const top = list[0];
            const [st, tone] = STATUS[t.status];
            const isIn = t.amount > 0;
            return (
              <li key={t.id} className={t.status === "NEW" ? "" : "done"}>
                <div className="btx-h">
                  <span className="nw">{ymd(t.date)}</span>
                  <span className="small mut nw">{t.account.name}</span>
                  <span className="btx-d">{t.description}</span>
                  <b className={`nw ${isIn ? "amt-in" : "amt-out"}`}>{isIn ? "入金 " : "出金 "}{yen(Math.abs(t.amount))}</b>
                  <Badge tone={tone}>{st}</Badge>
                </div>
                {t.status !== "NEW" ? (
                  <div className="btx-a">
                    <span className="small mut">{t.note}</span>
                    {t.invoiceId && <Link className="small" href={`/invoices/${t.invoiceId}`}>請求書を見る</Link>}
                    <form action={bankUndo}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="ret" value={ret} /><button className="btn sm">取り消す</button></form>
                  </div>
                ) : (
                  <>
                    {top ? (
                      <form action={bankApply} className="btx-a">
                        <input type="hidden" name="id" value={t.id} /><input type="hidden" name="ret" value={ret} /><Hidden s={top} />
                        <span>{top.sure ? <Badge tone="ok">確実</Badge> : <Badge tone="warn">候補</Badge>} <b>{label(top)}</b> <span className="small mut">{top.reason}</span></span>
                        <button className="btn sm pri">この処理で確定</button>
                      </form>
                    ) : <div className="btx-a small mut">提案はありません。下の「ほかの処理」から選んでください。</div>}
                    <details className="btx-more">
                      <summary className="small">ほかの処理</summary>
                      {list.slice(1).map((x, k) => (
                        <form key={k} action={bankApply} className="btx-a">
                          <input type="hidden" name="id" value={t.id} /><input type="hidden" name="ret" value={ret} /><Hidden s={x} />
                          <span><b>{label(x)}</b> <span className="small mut">{x.reason}</span></span>
                          <button className="btn sm">これにする</button>
                        </form>
                      ))}
                      {isIn && ctx && ctx.invoices.length > 0 && (
                        <form action={bankApply} className="btx-f">
                          <input type="hidden" name="id" value={t.id} /><input type="hidden" name="ret" value={ret} /><input type="hidden" name="how" value="invoice" />
                          <label className="f">請求書に消込
                            <select name="invoiceId" required defaultValue="">
                              <option value="" disabled>請求書を選ぶ</option>
                              {ctx.invoices.map((i) => <option key={i.id} value={i.id}>{i.number} {i.customerName} 残額{yen(i.rest)}</option>)}
                            </select>
                          </label>
                          <label className="f">差し引かれた振込手数料<input name="fee" inputMode="numeric" placeholder="0" /></label>
                          <label className="check small"><input type="checkbox" name="rememberPayer" defaultChecked />この振込名義を顧客に覚える</label>
                          <button className="btn sm">消込む</button>
                        </form>
                      )}
                      {!isIn && cards.length > 0 && (
                        <form action={bankApply} className="btx-f">
                          <input type="hidden" name="id" value={t.id} /><input type="hidden" name="ret" value={ret} /><input type="hidden" name="how" value="card" /><input type="hidden" name="payDate" value="upto" />
                          <label className="f">クレジットカードの引落し<small>未払金／現金預金で仕訳し、このころまでのカード明細を引落し済みにします</small>
                            <select name="cardId" required defaultValue="">
                              <option value="" disabled>カードを選ぶ</option>
                              {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          </label>
                          <button className="btn sm">引落しにする</button>
                        </form>
                      )}
                      <form action={bankApply} className="btx-f">
                        <input type="hidden" name="id" value={t.id} /><input type="hidden" name="ret" value={ret} /><input type="hidden" name="how" value="account" />
                        <label className="f">{isIn ? "入金の相手の勘定科目" : "出金の勘定科目"}
                          <select name="code" required defaultValue="">
                            <option value="" disabled>科目を選ぶ</option>
                            {accts.filter((a) => a.code !== "111").map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}
                          </select>
                        </label>
                        <label className="f">摘要<input name="memo" defaultValue={t.description} /></label>
                        <label className="f">消費税<select name="tax" defaultValue={""}><option value="">含まない・対象外</option><option value="10">10%を含む</option><option value="8">8%（軽減）を含む</option></select></label>
                        <label className="check small"><input type="checkbox" name="remember" defaultChecked />次から同じ摘要に提案する</label>
                        <button className="btn sm">仕訳する</button>
                      </form>
                      <form action={bankApply} className="btx-f">
                        <input type="hidden" name="id" value={t.id} /><input type="hidden" name="ret" value={ret} /><input type="hidden" name="how" value="ignore" />
                        <label className="f">仕訳しない<small>口座間の振替、ATMでの入出金、すでに別の方法で記帳したものなど</small><input name="note" placeholder="理由（任意）" /></label>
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
    </>
  );
}
