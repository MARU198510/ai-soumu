import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requireOp } from "@/lib/auth";
import { db } from "@/lib/db";
import { ymd } from "@/lib/format";
import { EFF_LABEL, effective, type Eff } from "@/lib/contract";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "契約企業" };

export default async function Tenants({ searchParams }: { searchParams: SP }) {
  await requireOp();
  const sp = await searchParams, q = one(sp.q).trim(), f = one(sp.f);
  const has = { contains: q, mode: "insensitive" as const };
  const where: Prisma.TenantWhereInput = q ? { OR: [{ name: has }, { code: has }, { contactName: has }, { email: has }, { phone: has }] } : {};
  const list = (await db.tenant.findMany({ where, include: { plan: true, usages: { orderBy: { date: "desc" }, take: 1 } }, orderBy: { code: "desc" } })).map((t) => ({ ...t, eff: effective(t) })).filter((t) => !f || t.eff === f);
  return (
    <>
      <Top title="契約企業" lead="AI総務を使っている会社の契約・ライセンス・利用状況です。"><Link className="btn pri" href="/tenants/new">契約企業を登録</Link></Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <form className="inline" style={{ marginBottom: 16, maxWidth: 640 }}>
        <input name="q" defaultValue={q} placeholder="会社名・担当者・メール・電話で探す" aria-label="検索" />
        <select name="f" defaultValue={f} aria-label="状態"><option value="">すべての状態</option>{(Object.keys(EFF_LABEL) as Eff[]).map((k) => <option key={k} value={k}>{EFF_LABEL[k].label}</option>)}</select>
        <button className="btn">探す</button>
      </form>
      <div className="tbl">
        <table>
          <thead><tr><th>番号</th><th>会社名</th><th>状態</th><th>プラン</th><th>期限</th><th>版</th><th className="r">会社アカウント</th><th className="r">従業員</th><th>最後の連絡</th></tr></thead>
          <tbody>{list.map((t) => (
            <tr key={t.id}>
              <td className="nw">{t.code}</td><td><Link href={`/tenants/${t.id}`}><b>{t.name}</b></Link></td>
              <td><Badge tone={EFF_LABEL[t.eff].tone}>{EFF_LABEL[t.eff].label}</Badge></td>
              <td className="nw">{t.plan.name}{t.status !== "TRIAL" && <span className="mut small">（{t.cycle === "YEARLY" ? "年払い" : "月払い"}）</span>}</td>
              <td className="nw">{t.endDate ? `解約 ${ymd(t.endDate)}` : t.status === "TRIAL" && t.trialEnd ? `お試し ${ymd(t.trialEnd)}` : "自動更新"}</td>
              <td>{t.appVersion ?? "-"}</td><td className="r">{t.usages[0]?.admins ?? "-"}</td><td className="r">{t.usages[0]?.employees ?? "-"}</td>
              <td className="nw">{t.lastSeenAt ? ymd(t.lastSeenAt) : "-"}</td>
            </tr>))}</tbody>
        </table>
        {!list.length && <div className="empty">{q || f ? "見つかりませんでした。" : "まだ登録がありません。「契約企業を登録」から始めてください。"}</div>}
      </div>
    </>
  );
}
