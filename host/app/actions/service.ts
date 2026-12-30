"use server";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit, requireAdmin, requireOp } from "@/lib/auth";
import { attempt, back, str } from "@/lib/action";
import { OpError } from "@/lib/errors";
import { parseYmd } from "@/lib/format";
import { collectApp, makeZip } from "@/lib/zip";

const APP_ROOT = resolve(process.cwd(), "..");
const MAX = 8 * 1024 * 1024;

/* ---------- 版の配布 ---------- */
export async function createRelease(f: FormData) {
  const s = await requireAdmin();
  return attempt("/releases", "配布ファイルを登録しました。内容を確かめて「公開する」を押すと、お客さまに知らせます", async () => {
    const up = f.get("file");
    let version = str(f, "version"), file: Buffer;
    if (up instanceof File && up.size > 0) {
      if (up.size > MAX) throw new OpError("ファイルは8MBまでにしてください");
      file = Buffer.from(await up.arrayBuffer());
      if (file.subarray(0, 4).toString("latin1") !== "PK\x03\x04") throw new OpError("ZIPファイルを選んでください");
    } else {
      const pkg = resolve(APP_ROOT, "package.json");
      const p = existsSync(pkg) ? (JSON.parse(readFileSync(pkg, "utf8")) as { name?: string; version?: string }) : null;
      if (p?.name !== "ai-soumu") throw new OpError("AI総務本体のフォルダが見つかりません。ZIPファイルを選んでください");
      if (version && version !== p.version) throw new OpError(`このPCのAI総務は ${p.version} です。版の番号は package.json の version に合わせてください`);
      version = p.version ?? "";
      file = makeZip(collectApp(APP_ROOT));
    }
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new OpError("版は 1.2.3 の形で入力してください");
    if (await db.release.findUnique({ where: { version }, select: { id: true } })) throw new OpError(`${version} は登録済みです。AI総務の package.json の version を上げてください`);
    await db.release.create({ data: { version, notes: str(f, "notes"), required: f.get("required") === "on", fileName: `ai-soumu-${version}.zip`, fileSize: file.length, sha256: createHash("sha256").update(file).digest("hex"), file: new Uint8Array(file) } });
    await audit(s, "版を登録", version);
  });
}

export async function setPublished(id: string, publish: boolean) {
  const s = await requireAdmin();
  return attempt("/releases", "変更しました", async () => {
    const r = await db.release.findUniqueOrThrow({ where: { id }, omit: { file: true } });
    if (!!r.publishedAt === publish) return; // 2度押し・別の画面で済んでいる
    await db.release.update({ where: { id }, data: { publishedAt: publish ? new Date() : null } });
    await audit(s, publish ? "版を公開" : "版の公開を取りやめ", r.version);
  });
}

/* ---------- お知らせ ---------- */
export async function createNotice(f: FormData) {
  const s = await requireOp();
  return attempt("/notices", "お知らせを登録しました", async () => {
    const title = str(f, "title"), body = str(f, "body"), from = parseYmd(str(f, "from")), to = str(f, "to") ? parseYmd(str(f, "to")) : null;
    if (!title || !body) throw new OpError("タイトルと内容を入力してください");
    if (Number.isNaN(from.getTime()) || (to && !(to >= from))) throw new OpError("表示する期間を確認してください");
    const [kind, id] = str(f, "target").split(":");
    await db.notice.create({ data: { title, body, from, to, important: f.get("important") === "on", planId: kind === "plan" ? id : null, tenantId: kind === "tenant" ? id : null } });
    await audit(s, "お知らせを登録", title);
  });
}
export async function deleteNotice(id: string) {
  const s = await requireOp();
  return attempt("/notices", "お知らせを削除しました", async () => {
    const n = await db.notice.findUnique({ where: { id } });
    if (n && (await db.notice.deleteMany({ where: { id } })).count) await audit(s, "お知らせを削除", n.title);
  });
}

/* ---------- 問い合わせ ---------- */
export async function createTicket(f: FormData) {
  const s = await requireOp();
  const title = str(f, "title"), body = str(f, "body"), tenantId = str(f, "tenantId");
  if (!title || !body || !(await db.tenant.findUnique({ where: { id: tenantId }, select: { id: true } }))) back("/tickets", { error: "会社・件名・内容を入力してください" });
  const t = await db.ticket.create({ data: { tenantId, title, channel: str(f, "channel"), notes: { create: { author: s.name, body } } } });
  await audit(s, "問い合わせを登録", title);
  redirect(`/tickets/${t.id}`);
}
export async function addTicketNote(id: string, f: FormData) {
  const s = await requireOp();
  return attempt(`/tickets/${id}`, "記録しました", async () => {
    const body = str(f, "body"), st = str(f, "status");
    if (st !== "OPEN" && st !== "DOING" && st !== "DONE") throw new OpError("状態を選んでください");
    await db.ticket.update({ where: { id }, data: { status: st, ...(body ? { notes: { create: { author: s.name, body } } } : {}) } });
  });
}
