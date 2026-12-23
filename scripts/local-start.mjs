// AI総務をこのPCで起動する（Windows / Mac / Linux 共通）
//   node scripts/local-start.mjs          … 起動（初回は設定・準備も自動）
//   node scripts/local-start.mjs --demo   … サンプルデータを入れてから起動（今のデータは消えません。サンプル会社だけ作り直します）
//   node scripts/local-start.mjs --check  … 準備だけして起動しない
//   node scripts/local-start.mjs --create-db … PostgreSQL に AI総務用のユーザーを作り、.env に接続先を書く（初回だけ）
import { spawnSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const args = new Set(process.argv.slice(2));
const PORT = process.env.PORT || "3000";
const isWin = process.platform === "win32";

const say = (s) => console.log(`\n▶ ${s}`);
function fail(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}
function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { stdio: opts.quiet ? "pipe" : "inherit", shell: isWin, encoding: "utf8", env: { ...process.env, ...opts.env } });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

// 1. Node.js の版
const major = Number(process.versions.node.split(".")[0]);
if (major < 20) fail(`Node.js ${process.versions.node} は古すぎます。https://nodejs.org から「LTS」版（20以上）を入れ直してください。`);

// 2. 設定ファイル（.env）。なければ作り、AUTH_SECRET をランダムに入れる
if (!existsSync(".env")) {
  say("設定ファイル .env を作ります");
  copyFileSync(".env.example", ".env");
  const secret = randomBytes(32).toString("base64url");
  writeFileSync(".env", readFileSync(".env", "utf8").replace(/^AUTH_SECRET=.*$/m, `AUTH_SECRET="${secret}"`));
  console.log("  .env を作りました。データベースの接続先（DATABASE_URL）が違う場合は .env を開いて直してください。");
}
// 2b. データベースのユーザー作成（--create-db）。パスワードはランダムに作って .env に保存する
if (args.has("--create-db")) {
  say("PostgreSQL に AI総務用のユーザー「soumu」を作ります");
  const psql = findPsql();
  if (!psql) fail("PostgreSQL が見つかりません。README の「このPCで使う（Windows）」の手順1で PostgreSQL を入れてください。");
  const pw = randomBytes(18).toString("base64url");
  const sql = `DO $$BEGIN IF EXISTS (SELECT FROM pg_roles WHERE rolname='soumu') THEN ALTER ROLE soumu WITH LOGIN CREATEDB PASSWORD '${pw}'; ELSE CREATE ROLE soumu LOGIN CREATEDB PASSWORD '${pw}'; END IF; END$$;`;
  console.log("  PostgreSQL を入れたときに決めた「postgres」のパスワードを聞かれたら入力してください（入力中の文字は表示されません）。");
  const r = spawnSync(psql, ["-h", "localhost", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { stdio: "inherit" });
  if (r.status !== 0) fail("ユーザーを作れませんでした。postgres のパスワードが合っているか確認して、もう一度お試しください。");
  const url = `postgresql://soumu:${pw}@localhost:5432/soumu`;
  writeFileSync(".env", readFileSync(".env", "utf8").replace(/^DATABASE_URL=.*$/m, `DATABASE_URL="${url}"`).replace(/^DIRECT_URL=.*$/m, `DIRECT_URL="${url}"`));
  console.log("  OK（接続先を .env に保存しました）");
}
function findPsql() {
  if (isWin) {
    for (const base of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].filter(Boolean)) {
      const dir = join(base, "PostgreSQL");
      if (!existsSync(dir)) continue;
      const vers = readdirSync(dir).filter((v) => existsSync(join(dir, v, "bin", "psql.exe"))).sort((a, b) => Number(b) - Number(a));
      if (vers.length) return join(dir, vers[0], "bin", "psql.exe");
    }
    return null;
  }
  return spawnSync("psql", ["--version"]).status === 0 ? "psql" : null;
}

const env = Object.fromEntries(
  readFileSync(".env", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => {
    const i = l.indexOf("=");
    return [l.slice(0, i), l.slice(i + 1).trim().replace(/^"(.*)"$/, "$1")];
  }),
);
if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32 || env.AUTH_SECRET.startsWith("change-me")) fail(".env の AUTH_SECRET を32文字以上のランダムな文字列にしてください（.env を消してもう一度起動すると自動で作られます）。");

// 2c. すでに起動しているか。起動したまま更新すると、使用中のファイルを書き換えられず失敗するので、先に確かめる
const listening = (host) => new Promise((resolve) => {
  const s = connect({ port: Number(PORT), host });
  const done = (v) => { s.destroy(); resolve(v); };
  s.setTimeout(1000, () => done(false)).on("connect", () => done(true)).on("error", () => done(false));
});
if (!args.has("--check") && ((await listening("127.0.0.1")) || (await listening("::1")))) {
  fail(`AI総務はすでに起動しています（またはほかのソフトがポート ${PORT} を使っています）。\n  そのまま使う場合：ブラウザで http://localhost:${PORT} を開いてください。\n  更新した版に切り替える場合：前に開いた黒い画面を閉じてから、もう一度起動してください。`);
}

// 3. 部品のインストール（初回と、package.json が変わったとき）
const lock = "node_modules/.package-lock.json";
if (!existsSync(lock) || statSync("package-lock.json").mtimeMs > statSync(lock).mtimeMs) {
  say("必要な部品をインストールします（初回は数分かかります）");
  if (!run("npm", ["install", "--no-audit", "--no-fund"]).ok) fail("部品のインストールに失敗しました。インターネットにつながっているか確認して、もう一度起動してください。");
}

// 3b. データベースの部品（Prisma Client）を作り直す（プログラムの更新で表が増えたとき）
// 最後に書かれる schema.prisma の日時で判断する（途中で失敗したときに、次の起動で作り直すため）
const gen = "node_modules/.prisma/client/schema.prisma";
if (!existsSync(gen) || statSync("prisma/schema.prisma").mtimeMs > statSync(gen).mtimeMs) {
  say("データベースの部品を更新します");
  if (!run("npx", ["prisma", "generate"], { quiet: true }).ok) fail("データベースの部品を作れませんでした。AI総務の黒い画面がほかに開いていたら、すべて閉じてからもう一度起動してください。");
}

// 4. データベースの表を最新にする
say("データベースを確認しています");
const mig = run("npx", ["prisma", "migrate", "deploy"], { quiet: true });
if (!mig.ok) {
  console.error(mig.out.split("\n").filter((l) => /error|P\d{4}/i.test(l)).slice(0, 5).join("\n"));
  if (/P1001|Can't reach|ECONNREFUSED/i.test(mig.out))
    fail("データベース（PostgreSQL）に接続できません。PostgreSQL が起動しているか確認してください。\n  Windows：スタートメニュー →「サービス」→「postgresql-x64-16」が「実行中」か確認\n  手順は README の「このPCで使う（Windows）」を見てください。");
  if (/P1000|authentication failed|password/i.test(mig.out))
    fail("データベースのユーザー名かパスワードが違います。.env の DATABASE_URL と DIRECT_URL を確認してください。");
  if (/P1003|does not exist/i.test(mig.out))
    fail("データベース「soumu」がまだありません。README の「このPCで使う（Windows）」の手順2を行ってください。");
  fail("データベースの準備に失敗しました。上のメッセージを確認してください。");
}
console.log("  OK");

if (args.has("--demo")) {
  say("サンプルデータを入れます");
  if (!run("npx", ["tsx", "prisma/seed.ts"]).ok) fail("サンプルデータを入れられませんでした。");
}

// 5. 画面の組み立て（初回と、プログラムが更新されたとき）
function newest(dir) {
  let t = 0;
  if (!existsSync(dir)) return 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
  }
  return t;
}
const built = existsSync(".next/BUILD_ID") ? statSync(".next/BUILD_ID").mtimeMs : 0;
const src = Math.max(...["app", "components", "lib", "prisma"].map(newest), ...["package.json", "next.config.ts", "middleware.ts"].filter(existsSync).map((f) => statSync(f).mtimeMs));
if (!built || src > built) {
  say("画面を組み立てています（1〜3分かかります）");
  if (!run("npx", ["next", "build"]).ok) fail("組み立てに失敗しました。上のメッセージを確認してください。");
}

if (args.has("--check")) {
  console.log("\n✔ 準備ができました。");
  process.exit(0);
}

// 6. 起動してブラウザを開く
const url = `http://localhost:${PORT}`;
say(`AI総務を起動します → ${url}`);
console.log("  この画面を閉じると AI総務 は止まります。使っているあいだは開いたままにしてください。\n");
const app = spawn("npx", ["next", "start", "-p", PORT, "-H", "localhost"], { stdio: "inherit", shell: isWin });
setTimeout(() => {
  if (args.has("--no-open")) return;
  const opener = isWin ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { spawn(opener[0], opener[1], { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch { /* 開けなくても起動は続ける */ }
}, 2500);
app.on("exit", (code) => process.exit(code ?? 0));
