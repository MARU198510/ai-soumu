import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, ymd } from "@/lib/format";
import { one, Top, type SP } from "@/components/ui";

export const metadata = { title: "操作の記録" };

export default async function Audit({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const q = one((await searchParams).q).trim();
  const logs = await db.auditLog.findMany({
    where: { companyId: s.cid, ...(q ? { OR: [{ userName: { contains: q } }, { action: { contains: q } }, { target: { contains: q } }] } : {}) },
    orderBy: { createdAt: "desc" }, take: 300,
  });
  return (
    <>
      <Top title="操作の記録" lead="だれが・いつ・何をしたかを自動で記録しています。" />
      <form className="inline" style={{ marginBottom: 16, maxWidth: 520 }}>
        <input name="q" defaultValue={q} placeholder="名前・操作内容で探す" aria-label="検索" />
        <button className="btn">探す</button>
      </form>
      <div className="tbl">
        <table>
          <thead><tr><th>日時</th><th>だれが</th><th>何をした</th><th>対象</th></tr></thead>
          <tbody>{logs.map((l) => <tr key={l.id}><td className="nw">{ymd(l.createdAt)} {hm(l.createdAt)}</td><td>{l.userName}</td><td>{l.action}</td><td>{l.target}</td></tr>)}</tbody>
        </table>
        {!logs.length && <div className="empty">記録はありません。</div>}
      </div>
    </>
  );
}
