// 運営管理システムをこのPCで起動する（Windows / Mac / Linux 共通）
//   node host/scripts/start.mjs          … 起動（初回は設定・データベース・部品の準備も自動）
//   node host/scripts/start.mjs --check  … 準備だけして起動しない
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const args = new Set(process.argv.slice(2));
const PORT = process.env.PORT || "3100";
const isWin = process.platform === "win32";
const say = (s) => console.log(`\n▶ ${s}`);
const fail = (m) => { console.error(`\n✖ ${m}\n`); process.exit(1); };
const run = (cmd, a, quiet) => {
  const r = spawnSync(cmd, a, { stdio: quiet ? "pipe" : "inherit", shell: isWin, encoding: "utf8" });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};
const mtime = (f) => (existsSync(f) ? statSync(f).mtimeMs : 0);

if (Number(process.versions.node.split(".")[0]) < 20) fail("Node.js が古すぎます。https://nodejs.org から「LTS」版を入れ直してください。");

// 1. 設定ファイル。データベースの接続先は AI総務本体の .env から作る（データベースは別の soumu_host）
if (!existsSync(".env")) {
  const main = existsSync("../.env") ? readFileSync("../.env", "utf8").match(/^DATABASE_URL="?([^"\r\n]+)"?/m)?.[1] : null;
  if (!main || !URL.canParse(main)) fail("AI総務本体の設定（.env）が見つかりません。先に setup-db-windows.bat を実行してください。");
  const u = new URL(main);
  u.pathname = "/soumu_host";
  writeFileSync(".env", `# 運営管理システムの設定（自動で作成）。このファイルは人に渡さないでください\nDATABASE_URL="${u}"\nDIRECT_URL="${u}"\nAUTH_SECRET="${randomBytes(32).toString("base64url")}"\n`);
  say("設定ファイル host/.env を作りました");
}

const listening = (host) => new Promise((resolve) => {
  const s = connect({ port: Number(PORT), host });
  const done = (v) => { s.destroy(); resolve(v); };
  s.setTimeout(1000, () => done(false)).on("connect", () => done(true)).on("error", () => done(false));
});
if (!args.has("--check") && ((await listening("127.0.0.1")) || (await listening("::1")))) fail(`運営管理システムはすでに起動しています。ブラウザで http://localhost:${PORT} を開いてください。\n  更新した版に切り替える場合は、前に開いた黒い画面を閉じてから、もう一度起動してください。`);

// 2. 部品
if (mtime("package-lock.json") > mtime("node_modules/.package-lock.json")) {
  say("必要な部品をインストールします（初回は数分かかります）");
  if (!run("npm", ["install", "--no-audit", "--no-fund"]).ok) fail("部品のインストールに失敗しました。インターネットにつながっているか確認してください。");
}
if (mtime("prisma/schema.prisma") > mtime("node_modules/.prisma/client/schema.prisma")) {
  say("データベースの部品を更新します");
  if (!run("npx", ["prisma", "generate"], true).ok) fail("データベースの部品を作れませんでした。運営管理の黒い画面をすべて閉じてから、もう一度起動してください。");
}

// 3. データベース（なければ作る）
say("データベースを確認しています");
let mig = run("npx", ["prisma", "migrate", "deploy"], true);
if (!mig.ok && /permission denied to create database|データベースを作成する権限がありません/i.test(mig.out)) {
  // 新しいデータベースを作れないPCでは、AI総務のデータベースの中に専用の区画（スキーマ soumu_host）を作って使う
  const main = existsSync("../.env") ? readFileSync("../.env", "utf8").match(/^DATABASE_URL="?([^"\r\n]+)"?/m)?.[1] : null;
  if (main && URL.canParse(main)) {
    const u = new URL(main);
    u.searchParams.set("schema", "soumu_host");
    process.env.DATABASE_URL = process.env.DIRECT_URL = String(u);
    mig = run("npx", ["prisma", "migrate", "deploy"], true);
    if (mig.ok) {
      writeFileSync(".env", readFileSync(".env", "utf8").replace(/^DATABASE_URL=.*$/m, () => `DATABASE_URL="${u}"`).replace(/^DIRECT_URL=.*$/m, () => `DIRECT_URL="${u}"`));
      console.log("  AI総務のデータベースの中に、運営管理用の区画（soumu_host）を作りました");
    }
  }
}
if (!mig.ok) {
  console.error(mig.out.split("\n").filter((l) => /error|P\d{4}/i.test(l)).slice(0, 5).join("\n"));
  fail(/P1001|Can't reach/i.test(mig.out) ? "データベース（PostgreSQL）に接続できません。PostgreSQL が起動しているか確認してください。" : /P1000|authentication failed/i.test(mig.out) ? "データベースのパスワードが違います。host フォルダの .env を消してから、もう一度起動してください（設定を作り直します。データは消えません）。" : "データベースの準備に失敗しました。host/.env の接続先と、上のメッセージを確認してください。");
}
console.log("  OK");

// 4. 画面の組み立て
const newest = (dir) => readdirSync(dir, { withFileTypes: true }).reduce((t, e) => Math.max(t, e.isDirectory() ? newest(join(dir, e.name)) : mtime(join(dir, e.name))), 0);
if (Math.max(...["app", "components", "lib", "prisma"].map(newest), ...["package.json", "next.config.ts", "middleware.ts"].map(mtime)) > mtime(".next/BUILD_ID")) {
  say("画面を組み立てています（1〜3分かかります）");
  if (!run("npx", ["next", "build"]).ok) fail("組み立てに失敗しました。上のメッセージを確認してください。");
}
if (args.has("--check")) { console.log("\n✔ 準備ができました。"); process.exit(0); }

// 5. 起動
const url = `http://localhost:${PORT}`;
say(`運営管理システムを起動します → ${url}`);
console.log("  この画面を閉じると止まります。\n");
const app = spawn("npx", ["next", "start", "-p", PORT, "-H", "localhost"], { stdio: "inherit", shell: isWin });
setTimeout(() => {
  if (args.has("--no-open")) return;
  const [c, a] = isWin ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(c, a, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}, 2500);
app.on("exit", (code) => process.exit(code ?? 0));
