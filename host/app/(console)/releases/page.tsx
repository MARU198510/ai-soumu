import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { compareVersion } from "@/lib/license-token";
import { ymd } from "@/lib/format";
import { createRelease, setPublished } from "@/app/actions/service";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "版の配布" };

export default async function Releases({ searchParams }: { searchParams: SP }) {
  await requireAdmin();
  const sp = await searchParams;
  const list = (await db.release.findMany({ omit: { file: true } })).sort((a, b) => compareVersion(b.version, a.version));
  const pkg = resolve(process.cwd(), "..", "package.json");
  const here = existsSync(pkg) ? (JSON.parse(readFileSync(pkg, "utf8")) as { name?: string; version?: string }) : null;
  const local = here?.name === "ai-soumu" ? here.version : null;
  return (
    <>
      <Top title="版の配布" lead="AI総務の新しい版を登録して公開すると、お客さまの画面に「新しい版があります」と表示されます。" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="tbl" style={{ marginBottom: 16 }}><table>
        <thead><tr><th>版</th><th>変更点</th><th className="r">大きさ</th><th>状態</th><th></th></tr></thead>
        <tbody>{list.map((r) => <tr key={r.id}><td><b>{r.version}</b>{r.required && <> <Badge tone="ng">重要</Badge></>}</td><td className="pre">{r.notes || "-"}</td><td className="r">{Math.ceil(r.fileSize / 1024).toLocaleString()} KB</td>
          <td className="nw">{r.publishedAt ? <Badge tone="ok">公開中（{ymd(r.publishedAt)}）</Badge> : <Badge>未公開</Badge>}</td>
          <td><div className="actions"><a className="btn sm" href={`/releases/${r.id}/file`}>ZIPを保存</a><form action={setPublished.bind(null, r.id, !r.publishedAt)}><button className={`btn sm ${r.publishedAt ? "" : "pri"}`}>{r.publishedAt ? "公開をやめる" : "公開する"}</button></form></div></td></tr>)}</tbody>
      </table>{!list.length && <div className="empty">まだ登録がありません。</div>}</div>
      <form action={createRelease} className="card form" style={{ maxWidth: 760 }}>
        <h2 style={{ margin: 0 }}>新しい版を登録</h2>
        {local ? <p style={{ margin: 0 }}>このPCにあるAI総務（版 <b>{local}</b>）から配布ファイルを自動で作ります。キー（.env）とこの運営管理システムは含まれません。</p> : <p style={{ margin: 0 }}>配布するZIPファイルを選んでください。</p>}
        <label className="f">変更点（お客さまに表示されます）<textarea name="notes" /></label>
        <label className="check"><input type="checkbox" name="required" />重要な更新（法改正・不具合の修正など、早めの更新をお願いする）</label>
        <details open={!local}><summary>別のZIPファイルを使う</summary><div className="cols" style={{ marginTop: 8 }}><label className="f">版（例 1.2.3）<input name="version" /></label><label className="f">ZIPファイル（8MBまで）<input name="file" type="file" accept=".zip,application/zip" /></label></div></details>
        <div><button className="btn pri">登録する</button></div>
      </form>
    </>
  );
}
