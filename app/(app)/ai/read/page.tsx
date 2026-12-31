import { aiStatus } from "@/lib/ai";
import { EXPENSE_ACCOUNTS } from "@/lib/ai-data";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { ymd, yen } from "@/lib/format";
import { Msg, one, Top, type SP } from "@/components/ui";
import { InvoiceReader } from "@/components/InvoiceReader";

export const metadata = { title: "請求書の読み取り" };

export default async function ReadPage({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const ai = await aiStatus();
  const recent = await db.journalEntry.findMany({
    where: { companyId: s.cid, source: "AI読み取り" }, include: { lines: true }, orderBy: { createdAt: "desc" }, take: 10,
  });
  return (
    <>
      <Top title="請求書の読み取り" lead="届いた請求書や領収書の写真・PDFから、AIが金額や日付を読み取って会計に登録します。" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <InvoiceReader enabled={ai.enabled} local={ai.provider === "ollama"} accounts={EXPENSE_ACCOUNTS} />
      <section className="card" style={{ marginTop: 16 }}>
        <h2>読み取りで登録した請求書</h2>
        {recent.length === 0 ? <p className="mut">まだありません。</p> : (
          <div className="tbl"><table>
            <thead><tr><th>日付</th><th>内容</th><th className="r">金額（税込）</th></tr></thead>
            <tbody>{recent.map((e) => <tr key={e.id}><td className="nw">{ymd(e.date)}</td><td>{e.memo}</td><td className="r">{yen(e.lines.reduce((a, l) => a + l.credit, 0))}</td></tr>)}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
