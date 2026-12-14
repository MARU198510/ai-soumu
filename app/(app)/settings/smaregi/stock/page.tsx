import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { compareStock } from "@/lib/smaregi/sync";
import { smaregiAlign } from "@/app/actions/smaregi";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "在庫の比較（スマレジ）" };
export const dynamic = "force-dynamic";

export default async function SmaregiStock({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const storeId = one(sp.store);
  let data: Awaited<ReturnType<typeof compareStock>> | null = null;
  let error = "";
  try { data = await compareStock(s.cid, storeId, undefined, { importFirst: true }); } catch (e) { error = (e as Error).message; }
  const diff = data?.rows.filter((r) => r.ours !== r.theirs) ?? [];
  return (
    <>
      <Top title={`在庫の比較${data ? `：${data.store.storeName}` : ""}`} lead="スマレジとつながっている商品について、AI総務の倉庫の数とスマレジの店舗の数を比べます（未取り込みの売上を先に取り込みます）。">
        <Link className="btn" href="/settings/smaregi">連携の設定へ戻る</Link>
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error) || error} />
      {data && (
        <>
          {diff.length > 0 ? (
            <div className="card inline" style={{ marginBottom: 16 }}>
              <span><b>{diff.length}品目</b>で数が違います。どちらの数に合わせますか？</span>
              <form action={smaregiAlign.bind(null, storeId, "smaregi")}><button className="btn pri">スマレジをAI総務の数に合わせる</button></form>
              <form action={smaregiAlign.bind(null, storeId, "ours")}><button className="btn">AI総務をスマレジの数に合わせる</button></form>
            </div>
          ) : <div className="alert ok">すべての商品で数が一致しています。</div>}
          <div className="tbl">
            <table>
              <thead><tr><th>商品コード</th><th>商品名</th><th className="r">AI総務</th><th className="r">スマレジ</th><th className="r">差</th></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.code}</td><td>{r.name}</td><td className="r">{r.ours}</td><td className="r">{r.theirs}</td>
                    <td className="r">{r.ours === r.theirs ? <Badge tone="ok">一致</Badge> : <Badge tone="warn">{r.ours - r.theirs > 0 ? "+" : ""}{r.ours - r.theirs}</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small mut">「AI総務をスマレジの数に合わせる」は、差を棚卸調整として在庫に記録し、棚卸と同じように仕訳します（不足は棚卸減耗損、超過は雑収入）。</p>
        </>
      )}
    </>
  );
}
