// PCの中で動く無料のAI（Ollama）の準備。モデルを入れて、日本語で返事ができるか確かめる
//   node scripts/setup-ai.mjs               … 標準のモデル（qwen3.5:4b）
//   node scripts/setup-ai.mjs qwen3.5:9b    … 別のモデル
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { freemem, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = existsSync(join(root, ".env")) ? readFileSync(join(root, ".env"), "utf8") : "";
const conf = (k) => env.match(new RegExp(`^${k}=[ \\t]*"?([^"\\r\\n]*)`, "m"))?.[1].trim() || "";
const base = (conf("OLLAMA_URL") || "http://127.0.0.1:11434").replace(/\/+$/, "");
const model = process.argv[2] || conf("OLLAMA_MODEL") || "qwen3.5:4b";
const isWin = process.platform === "win32";
const gb = (n) => (n / 1024 ** 3).toFixed(1);

const say = (s) => console.log(`\n▶ ${s}`);
function fail(msg) { console.error(`\n✖ ${msg}\n`); process.exit(1); }

say("Ollama を確かめています");
const up = await fetch(`${base}/api/version`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok && r.json()).catch(() => null);
if (!up) {
  if (isWin) spawn("cmd", ["/c", "start", "", "https://ollama.com/download/windows"], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  fail("Ollama が動いていません。\n  まだ入れていない場合：開いたページから Ollama をダウンロードして入れてください（無料）。\n  入れてある場合：スタートメニューから「Ollama」を起動してください。\n  そのあと、このファイルをもう一度実行してください。");
}
console.log(`  OK（Ollama ${up.version}）`);
console.log(`  PCのメモリ：${gb(totalmem())}GB（空き ${gb(freemem())}GB）`);
if (totalmem() < 7.5 * 1024 ** 3) console.log("  メモリが8GBより少ないため、動きが遅いか、動かないことがあります。");

const have = await fetch(`${base}/api/tags`).then((r) => r.json()).then((j) => (j.models ?? []).some((m) => m.name === model || m.name === `${model}:latest`)).catch(() => false);
if (have) console.log(`  AIのモデル ${model} は入っています`);
else {
  say(`AIのモデル ${model} を入れます（標準のモデルは約3.4GB。初回は数分〜数十分かかります）`);
  let last = "";
  await stream("/api/pull", { model }, (c) => {
    const s = c.total ? `  ダウンロード中 ${Math.floor(((c.completed ?? 0) / c.total) * 100)}%（${gb(c.total)}GB）` : `  ${c.status ?? ""}`;
    if (s !== last) process.stdout.write(`\r${(last = s).padEnd(60)}`);
  }).catch((e) => fail(`モデルを入れられませんでした（${e.message}）。\n  インターネットにつながっているか、Cドライブに10GB以上の空きがあるか確かめて、もう一度実行してください。Ollama が古い場合は入れ直してください。`));
  console.log("\n  OK");
}

say("返事ができるか試しています（初回は1〜2分かかることがあります）");
const t = Date.now();
let text = "";
await stream("/api/chat", { model, think: false, messages: [{ role: "user", content: "「準備ができました」とだけ答えてください。" }], options: { num_ctx: 16384, num_predict: 50 } }, (c) => { text += c.message?.content ?? ""; })
  .catch((e) => fail(/memory/i.test(e.message) ? "メモリが足りませんでした。ほかのソフトを閉じて、もう一度実行してください。" : `AIが返事をできませんでした（${e.message}）。PCを再起動して、もう一度お試しください。`));
console.log(`  AI：${text.trim()}（${Math.round((Date.now() - t) / 1000)}秒）`);
console.log("\n✔ 準備ができました。AI総務の「AIアシスタント」を開くと使えます。");
if (conf("ANTHROPIC_API_KEY") && conf("AI_PROVIDER").toLowerCase() !== "ollama") console.log("  ※ .env に ANTHROPIC_API_KEY があるため、今は Claude（有料）が使われます。無料AIを使うには .env に AI_PROVIDER=ollama と書いてください。");

/** 1行ずつ届くJSONを読む */
async function stream(path, body, each) {
  const r = await fetch(`${base}${path}`, { method: "POST", body: JSON.stringify(body) });
  let buf = "";
  const dec = new TextDecoder();
  const line = (l) => { if (!l.trim()) return; const c = JSON.parse(l); if (c.error) throw new Error(c.error); each(c); };
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    const ls = buf.split("\n"); buf = ls.pop();
    ls.forEach(line);
  }
  line(buf);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}
