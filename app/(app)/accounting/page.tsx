import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { balances, ledger } from "@/lib/ledger";
import { cashFlow, profitAndLoss, type Row } from "@/lib/statements";
import { rateLabel } from "@/lib/tax";
import { PrintButton } from "@/components/PrintButton";
import { addDays, parseYmd, todayStr, ymd, yen } from "@/lib/format";
import { manualJournal } from "@/app/actions/accounting";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "会計" };
const TABS = [["journal", "仕訳帳"], ["ledger", "総勘定元帳"], ["cash", "現金預金出納帳"], ["trial", "試算表"], ["pl", "損益計算書"], ["bs", "貸借対照表"], ["cf", "キャッシュフロー計算書"]] as const;

export default async function Accounting({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const tab = one(sp.tab) || "journal";
  const valid = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(parseYmd(v).getTime());
  const today = todayStr();
  const to = valid(one(sp.to)) ? one(sp.to) : today;
  const toEx = addDays(parseYmd(to), 1);
  // 元帳・出納帳は月初から、キャッシュフローは年初から。損益計算書は空欄なら最初から
  const defFrom = tab === "ledger" || tab === "cash" ? to.slice(0, 8) + "01" : tab === "cf" ? to.slice(0, 5) + "01-01" : "";
  const from = valid(one(sp.from)) ? one(sp.from) : defFrom;
  const fromD = from ? parseYmd(from) : undefined;
  const hasFrom = ["ledger", "cash", "pl", "cf"].includes(tab);
  const accounts = tab === "ledger" ? await db.account.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" } }) : [];
  const code = accounts.some((a) => a.code === one(sp.a)) ? one(sp.a) : "";
  const title = TABS.find(([k]) => k === tab)?.[1] ?? "会計";
  return (
    <>
      <div className="noprint">
        <Top title="会計" lead="請求・入金・入庫・給与の仕訳は自動で作られます。手入力が必要な経費などはここで登録します。">
          {tab !== "journal" && <PrintButton />}
          {(tab === "ledger" || tab === "cash") && <a className="btn" href={`/accounting/export?${new URLSearchParams({ from, to, a: tab === "cash" ? "111" : code })}`}>CSVで書き出す</a>}
        </Top>
        <Msg ok={one(sp.ok)} error={one(sp.error)} />
        <nav className="tabs">{TABS.map(([k, l]) => <Link key={k} href={`/accounting?tab=${k}`} className={tab === k ? "on" : ""}>{l}</Link>)}</nav>
        {tab !== "journal" && (
          <form className="inline" style={{ maxWidth: tab === "ledger" ? 820 : hasFrom ? 560 : 380, marginBottom: 16 }}>
            <input type="hidden" name="tab" value={tab} />
            {tab === "ledger" && <label className="f">勘定科目<select name="a" defaultValue={code}><option value="">すべての科目</option>{accounts.map((a) => <option key={a.id} value={a.code}>{a.code} {a.name}</option>)}</select></label>}
            {hasFrom && <label className="f">いつから<input type="date" name="from" defaultValue={from} /></label>}
            <label className="f">{hasFrom ? "いつまで" : "いつ時点"}<input type="date" name="to" defaultValue={to} /></label>
            <button className="btn">表示</button>
          </form>
        )}
      </div>
      {tab !== "journal" && <PrintHead cid={s.cid} title={title} period={hasFrom ? `${from || "開始"} 〜 ${to}` : `${to} 時点`} />}
      {tab === "journal" && <Journal cid={s.cid} />}
      {tab === "ledger" && <Ledger cid={s.cid} from={fromD!} to={toEx} code={code} />}
      {tab === "cash" && <Ledger cid={s.cid} from={fromD!} to={toEx} code="111" cash />}
      {tab === "trial" && <Trial cid={s.cid} to={toEx} />}
      {tab === "pl" && <PL cid={s.cid} from={fromD} to={toEx} />}
      {tab === "bs" && <BS cid={s.cid} to={toEx} />}
      {tab === "cf" && <CF cid={s.cid} from={fromD!} to={toEx} />}
    </>
  );
}

/** 印刷したときだけ出る見出し */
async function PrintHead({ cid, title, period }: { cid: string; title: string; period: string }) {
  const c = await db.company.findUniqueOrThrow({ where: { id: cid }, select: { name: true } });
  return <div className="printonly"><h1>{title}</h1><p>{c.name}　{period}</p></div>;
}

const Rate = ({ r }: { r: number | null }) => (r ? <span className="small mut nw">{rateLabel(r)}</span> : null);

async function Ledger({ cid, from, to, code, cash }: { cid: string; from: Date; to: Date; code: string; cash?: boolean }) {
  const list = await ledger(cid, from, to, code || undefined);
  if (!list.length) return <div className="card empty">この期間の記録はありません。</div>;
  return (
    <>
      {list.map((a) => (
        <section key={a.code} style={{ marginBottom: 24 }}>
          {!cash && <h2>{a.code} {a.name}</h2>}
          <div className="tbl">
            <table>
              <thead><tr><th>日付</th><th>摘要</th><th>相手科目</th><th>税率</th><th className="r">{cash ? "入金" : "借方"}</th><th className="r">{cash ? "出金" : "貸方"}</th><th className="r">残高</th></tr></thead>
              <tbody>
                {a.carries && <tr><td></td><td className="mut">前からの繰越</td><td></td><td></td><td></td><td></td><td className="r">{yen(a.opening)}</td></tr>}
                {a.rows.map((l) => (
                  <tr key={l.id}>
                    <td className="nw">{ymd(l.date)}</td><td>{l.memo}</td><td className="nw">{l.other}</td><td><Rate r={l.taxRate} /></td>
                    <td className="r">{l.debit ? yen(l.debit) : ""}</td><td className="r">{l.credit ? yen(l.credit) : ""}</td><td className="r">{yen(l.balance)}</td>
                  </tr>
                ))}
                <tr><td></td><td><b>期間の合計</b></td><td></td><td></td><td className="r"><b>{yen(a.debit)}</b></td><td className="r"><b>{yen(a.credit)}</b></td><td className="r"><b>{yen(a.closing)}</b></td></tr>
              </tbody>
            </table>
          </div>
        </section>
      ))}
      <p className="small mut noprint">{cash ? "現金と預金は1つの科目「現金預金」でまとめて記録しています。口座ごとの入出金は「銀行明細」で確認できます。" : "売上や費用の科目の残高は、選んだ期間の最初を0円とした累計です。"}</p>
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
            <label className="f">消費税<select name="tax" defaultValue=""><option value="">分けない・対象外</option><option value="10">10%を含む</option><option value="8">8%（軽減）を含む</option></select></label>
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
                  <td>{d[i]?.account.name} <Rate r={d[i]?.taxRate ?? null} /></td><td className="r">{d[i] ? yen(d[i].debit) : ""}</td>
                  <td>{c[i]?.account.name} <Rate r={c[i]?.taxRate ?? null} /></td><td className="r">{c[i] ? yen(c[i].credit) : ""}</td>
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

async function PL({ cid, from, to }: { cid: string; from?: Date; to: Date }) {
  const p = profitAndLoss(await balances(cid, to, from));
  const rows: [string, number, boolean?][] = [
    ["売上高", p.sales, true], ["売上原価", p.cogs], ["売上総利益", p.gross, true],
    ...p.sga, ["販売費及び一般管理費 合計", p.sgaTotal, true], ["営業利益", p.operating, true],
    ...p.otherIncome, ...p.otherExpense.map(([k, v]) => [`${k}（営業外費用）`, v] as Row), ["当期純利益（税引前）", p.net, true],
  ];
  return <div className="tbl" style={{ maxWidth: 640 }}><table><tbody><Rows rows={rows} /></tbody></table></div>;
}

async function CF({ cid, from, to }: { cid: string; from: Date; to: Date }) {
  const [b, before] = await Promise.all([balances(cid, to, from), balances(cid, from)]);
  const c = cashFlow(b, before.find((x) => x.code === "111")?.balance ?? 0);
  const part = (title: string, rows: Row[], total: number) => (
    <><tr><th colSpan={2}>{title}</th></tr><Rows rows={[...rows, ["小計", total, true]]} /></>
  );
  return (
    <>
      <div className="tbl" style={{ maxWidth: 640 }}><table><tbody>
        {part("営業活動によるキャッシュフロー", c.operating, c.op)}
        {part("投資活動によるキャッシュフロー", c.investing, c.inv)}
        {part("財務活動によるキャッシュフロー", c.financing, c.fin)}
        <tr><th colSpan={2}>現金預金の動き</th></tr>
        <Rows rows={[["現金預金の増減", c.change, true], ["期間の最初の残高", c.opening], ["期間の最後の残高", c.closing, true]]} />
      </tbody></table></div>
      {!c.ok && <p className="alert ng" style={{ marginTop: 12 }}>合計が帳簿の現金預金の増減と一致していません。</p>}
      <p className="small mut noprint">間接法で作成しています。プラスはお金が増える動き、マイナスは減る動きです。</p>
    </>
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
