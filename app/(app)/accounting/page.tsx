import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { balances } from "@/lib/ledger";
import { addDays, parseYmd, todayStr, ymd, yen } from "@/lib/format";
import { manualJournal } from "@/app/actions/accounting";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "会計" };
const TABS = [["journal", "仕訳帳"], ["trial", "試算表"], ["pl", "損益計算書"], ["bs", "貸借対照表"]] as const;

export default async function Accounting({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const tab = one(sp.tab) || "journal";
  const to = one(sp.to) || todayStr();
  const toEx = addDays(parseYmd(to), 1);
  return (
    <>
      <Top title="会計" lead="請求・入金・入庫・給与の仕訳は自動で作られます。手入力が必要な経費などはここで登録します。" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <nav className="tabs">{TABS.map(([k, l]) => <Link key={k} href={`/accounting?tab=${k}`} className={tab === k ? "on" : ""}>{l}</Link>)}</nav>
      {tab !== "journal" && (
        <form className="inline" style={{ maxWidth: 380, marginBottom: 16 }}>
          <input type="hidden" name="tab" value={tab} />
          <label className="f">いつ時点<input type="date" name="to" defaultValue={to} /></label>
          <button className="btn">表示</button>
        </form>
      )}
      {tab === "journal" && <Journal cid={s.cid} />}
      {tab === "trial" && <Trial cid={s.cid} to={toEx} />}
      {tab === "pl" && <PL cid={s.cid} to={toEx} />}
      {tab === "bs" && <BS cid={s.cid} to={toEx} />}
    </>
  );
}

async function Journal({ cid }: { cid: string }) {
  const [entries, accounts] = await Promise.all([
    db.journalEntry.findMany({ where: { companyId: cid }, include: { lines: { include: { account: true } } }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 100 }),
    db.account.findMany({ where: { companyId: cid }, orderBy: { code: "asc" } }),
  ]);
  const opts = accounts.map((a) => <option key={a.id} value={a.code}>{a.code} {a.name}</option>);
  return (
    <>
      <details className="card" style={{ marginBottom: 16 }}>
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>仕訳を手で入力する</summary>
        <form action={manualJournal} className="form" style={{ marginTop: 16, maxWidth: 760 }}>
          <div className="cols">
            <label className="f"><span className="req">日付</span><input type="date" name="date" defaultValue={todayStr()} required /></label>
            <label className="f"><span className="req">金額</span><input type="number" name="amount" min={1} required /></label>
          </div>
          <label className="f"><span className="req">摘要</span><input name="memo" placeholder="例：12月分 事務所家賃" required /></label>
          <div className="cols">
            <label className="f">借方（増えた費用・資産）<select name="dr" defaultValue="621">{opts}</select></label>
            <label className="f">貸方（支払った手段など）<select name="cr" defaultValue="111">{opts}</select></label>
          </div>
          <div><button className="btn pri">登録する</button></div>
        </form>
      </details>
      <div className="tbl">
        <table>
          <thead><tr><th>日付</th><th>摘要</th><th>借方</th><th className="r">借方金額</th><th>貸方</th><th className="r">貸方金額</th><th>作成元</th></tr></thead>
          <tbody>
            {entries.map((e) => {
              const d = e.lines.filter((l) => l.debit), c = e.lines.filter((l) => l.credit);
              const n = Math.max(d.length, c.length);
              return Array.from({ length: n }, (_, i) => (
                <tr key={e.id + i}>
                  {i === 0 && <><td rowSpan={n} className="nw">{ymd(e.date)}</td><td rowSpan={n}>{e.memo}</td></>}
                  <td>{d[i]?.account.name}</td><td className="r">{d[i] ? yen(d[i].debit) : ""}</td>
                  <td>{c[i]?.account.name}</td><td className="r">{c[i] ? yen(c[i].credit) : ""}</td>
                  {i === 0 && <td rowSpan={n}><Badge tone={e.source === "手入力" ? "" : "pri"}>{e.source === "手入力" ? "手入力" : `自動：${e.source}`}</Badge></td>}
                </tr>
              ));
            })}
          </tbody>
        </table>
        {!entries.length && <div className="empty">まだ仕訳がありません。</div>}
      </div>
      <p className="small mut">新しい順に100件まで表示しています。</p>
    </>
  );
}

async function Trial({ cid, to }: { cid: string; to: Date }) {
  const b = (await balances(cid, to)).filter((x) => x.debit || x.credit);
  const td = b.reduce((a, x) => a + x.debit, 0), tc = b.reduce((a, x) => a + x.credit, 0);
  return (
    <div className="tbl">
      <table>
        <thead><tr><th>コード</th><th>勘定科目</th><th className="r">借方合計</th><th className="r">貸方合計</th><th className="r">残高</th></tr></thead>
        <tbody>
          {b.map((x) => <tr key={x.id}><td>{x.code}</td><td>{x.name}</td><td className="r">{yen(x.debit)}</td><td className="r">{yen(x.credit)}</td><td className="r">{yen(x.balance)}</td></tr>)}
          <tr><td></td><td><b>合計</b></td><td className="r"><b>{yen(td)}</b></td><td className="r"><b>{yen(tc)}</b></td><td>{td === tc ? <Badge tone="ok">貸借一致</Badge> : <Badge tone="ng">不一致</Badge>}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

function Rows({ rows }: { rows: [string, number, boolean?][] }) {
  return <>{rows.map(([k, v, strong]) => <tr key={k}><td>{strong ? <b>{k}</b> : <span style={{ paddingLeft: 16 }}>{k}</span>}</td><td className="r">{strong ? <b>{yen(v)}</b> : yen(v)}</td></tr>)}</>;
}

async function PL({ cid, to }: { cid: string; to: Date }) {
  const b = await balances(cid, to);
  const rev = b.filter((x) => x.type === "REVENUE"), exp = b.filter((x) => x.type === "EXPENSE");
  const sales = rev.reduce((a, x) => a + x.balance, 0), cogs = b.find((x) => x.code === "511")?.balance ?? 0;
  const sga = exp.filter((x) => x.code !== "511" && x.balance);
  const sgaT = sga.reduce((a, x) => a + x.balance, 0);
  return (
    <div className="tbl" style={{ maxWidth: 640 }}>
      <table><tbody>
        <Rows rows={[...rev.map((x) => [x.name, x.balance] as [string, number]), ["売上高 合計", sales, true], ["売上原価", cogs], ["売上総利益", sales - cogs, true], ...sga.map((x) => [x.name, x.balance] as [string, number]), ["販売費及び一般管理費 合計", sgaT, true], ["営業利益", sales - cogs - sgaT, true]]} />
      </tbody></table>
    </div>
  );
}

async function BS({ cid, to }: { cid: string; to: Date }) {
  const b = await balances(cid, to);
  const g = (t: string) => b.filter((x) => x.type === t && x.balance);
  const sum = (xs: typeof b) => xs.reduce((a, x) => a + x.balance, 0);
  const ni = sum(b.filter((x) => x.type === "REVENUE")) - sum(b.filter((x) => x.type === "EXPENSE"));
  const A = sum(g("ASSET")), L = sum(g("LIABILITY")), E = sum(g("EQUITY")) + ni;
  return (
    <div className="grid">
      <div className="tbl"><table><thead><tr><th>資産の部</th><th className="r">金額</th></tr></thead><tbody>
        <Rows rows={[...g("ASSET").map((x) => [x.name, x.balance] as [string, number]), ["資産 合計", A, true]]} />
      </tbody></table></div>
      <div className="tbl"><table><thead><tr><th>負債・純資産の部</th><th className="r">金額</th></tr></thead><tbody>
        <Rows rows={[...g("LIABILITY").map((x) => [x.name, x.balance] as [string, number]), ["負債 合計", L, true], ...g("EQUITY").map((x) => [x.name, x.balance] as [string, number]), ["当期純利益", ni], ["純資産 合計", E, true], ["負債・純資産 合計", L + E, true]]} />
      </tbody></table>
      {A !== L + E && <p className="alert ng" style={{ margin: 12 }}>資産と負債・純資産が一致していません。</p>}
      </div>
    </div>
  );
}
