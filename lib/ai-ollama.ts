import "server-only";
// PCの中で動く無料のAI（Ollama）とのやり取り。インターネットにもAnthropicにも送らない
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import * as z from "zod/v4";
import { commaNumbers, hasChinese, unknownNumbers } from "./ai-text";

const base = () => (process.env.OLLAMA_URL?.trim() || "http://127.0.0.1:11434").replace(/\/+$/, "");
/** 指定がないとき、入っているものを上から順に使う */
const PREFERRED = ["qwen3.5:9b", "qwen3.5:4b", "qwen3.5:2b"];
export const DEFAULT_OLLAMA_MODEL = "qwen3.5:4b";
// 会話の長さの上限。Ollama の初期値（4096）だと、会社のデータを渡したときに質問がこぼれてしまう
const NUM_CTX = 16384;
const MAX_TOOL_CHARS = 9000;
const TIMEOUT_MS = 10 * 60_000;

/** 利用者にそのまま見せてよい日本語のエラー */
export class OllamaError extends Error {}

type Call = { function: { name: string; arguments?: unknown } };
export type OllamaMessage = { role: "system" | "user" | "assistant" | "tool"; content: string; images?: string[]; tool_calls?: Call[]; tool_name?: string };
export type OllamaTool = { name: string; description?: string; input_schema: unknown; parse: (v: unknown) => unknown; run: (v: never) => unknown };

export type OllamaState = { ok: true; model: string } | { ok: false; reason: "down" | "no-model"; model: string };

/** Ollama が動いていて、使えるモデルが入っているか */
export async function ollamaState(): Promise<OllamaState> {
  const want = process.env.OLLAMA_MODEL?.trim();
  try {
    const res = await fetch(`${base()}/api/tags`, { cache: "no-store", signal: AbortSignal.timeout(2000) });
    if (!res.ok) throw new Error(String(res.status));
    const names = ((await res.json()) as { models?: { name: string }[] }).models?.map((m) => m.name) ?? [];
    const model = (want ? [want] : PREFERRED).find((m) => names.includes(m) || names.includes(`${m}:latest`));
    return model ? { ok: true, model } : { ok: false, reason: "no-model", model: want || DEFAULT_OLLAMA_MODEL };
  } catch {
    return { ok: false, reason: "down", model: want || DEFAULT_OLLAMA_MODEL };
  }
}

type Chunk = { message?: { content?: string; tool_calls?: Call[] }; done?: boolean; done_reason?: string; error?: string };

/** /api/chat を呼ぶ。遅いPCでは最初の返事まで数分かかるため、時間切れの短い fetch は使わない */
function chat(body: Record<string, unknown>): Promise<{ content: string; calls: Call[]; cut: boolean }> {
  return new Promise((resolve, reject) => {
    const url = new URL(`${base()}/api/chat`);
    const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) }, (res) => {
      let buf = "", content = "", cut = false, finished = false;
      const calls: Call[] = [];
      const line = (l: string) => {
        if (!l.trim()) return;
        const c = JSON.parse(l) as Chunk;
        if (c.error) throw new OllamaError(toJa(c.error));
        content += c.message?.content ?? "";
        calls.push(...(c.message?.tool_calls ?? []));
        if (c.done) { finished = true; cut = c.done_reason === "length"; }
      };
      const guard = (f: () => void) => { try { f(); } catch (e) { reject(e); req.destroy(); } };
      res.setEncoding("utf8");
      res.on("data", (d: string) => guard(() => {
        buf += d;
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        lines.forEach(line);
      }));
      res.on("end", () => guard(() => {
        line(buf);
        if (!finished) throw new OllamaError("無料AI（Ollama）の返事が途中で切れました。もう一度お試しください。");
        resolve({ content, calls, cut });
      }));
      res.on("error", (e) => reject(netError(e)));
    });
    req.on("error", (e) => reject(netError(e)));
    req.end(JSON.stringify({ ...body, stream: true, think: false, keep_alive: "15m" }));
  });
}

function netError(e: Error) {
  if (e instanceof OllamaError) return e;
  if (e.name === "AbortError" || e.name === "TimeoutError") return new OllamaError("無料AIの返事に10分以上かかったため、止めました。質問を短くするか、小さいモデルをお試しください。");
  return new OllamaError("無料AI（Ollama）につながりません。Ollama が起動しているか確認してください。");
}
function toJa(m: string) {
  if (/memory/i.test(m)) return "PCのメモリが足りず、AIを動かせませんでした。ほかのソフトを閉じるか、小さいモデル（qwen3.5:2b）をお試しください。";
  if (/not found/i.test(m)) return "AIのモデルが入っていません。setup-ai-windows.bat をもう一度実行してください。";
  if (/image/i.test(m)) return "この画像はAIで読めませんでした。別の写真かPDFでお試しください。";
  return `無料AI（Ollama）でエラーが起きました：${m.slice(0, 200)}`;
}

// 小さいモデルが <think> を本文に混ぜたときに取り除く
const clean = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
const clip = (s: string) => (s.length <= MAX_TOOL_CHARS ? s : `${s.slice(0, MAX_TOOL_CHARS)}\n…（長いので、ここから後は省略。一部だけのデータであることを利用者に伝えること）`);

/** ツールを使いながら答える */
export async function ollamaAssistant(model: string, system: string, history: OllamaMessage[], tools: OllamaTool[]): Promise<string> {
  const messages: OllamaMessage[] = [{ role: "system", content: system }, ...history];
  const defs = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  // 答えの数字を確かめる元（会話とツールの結果）
  const sources = history.map((h) => h.content);
  // 会社のデータの質問なのに、調べずに答えようとしたら1回だけ調べさせる
  const needsData = /売上|入金|請求|顧客|取引先|在庫|商品|発注|給与|残業|利益|費用|経費|損益|資金|予測|見通し|登録|記録/.test(history[history.length - 1].content);
  let checked = false, used = false, nudged = false;
  for (let i = 0; i < 8; i++) {
    const r = await chat({ model, messages, tools: defs, options: { num_ctx: NUM_CTX, num_predict: 3000, temperature: 0.2 } });
    if (!r.calls.length) {
      if (needsData && !used && !nudged) {
        nudged = true;
        messages.push({ role: "assistant", content: r.content }, { role: "user", content: "まだツールを使っていません。合うツールを呼んで実際のデータを調べてから（登録・記録の依頼なら、そのツールで行ってから）、最初の質問に答えてください。会社名などの必要な情報が足りないときだけ、それを質問してください。" });
        continue;
      }
      const text = clean(r.content), bad = unknownNumbers(text, sources);
      if (!bad.length) return text;
      if (checked) return `${text}\n\n**注意：** 次の数字は会社のデータで確かめられませんでした。各画面で確かめてください：${bad.join("、")}`;
      checked = true;
      messages.push({ role: "assistant", content: r.content }, { role: "user", content: `答えの中の ${bad.join("、")} は、ツールの結果にありません。数字を作らず、足りないデータはツールを（期間などを変えて）もう一度呼んで調べ、最初の質問に答え直してください。間違いのおわびや説明は不要です。` });
      continue;
    }
    messages.push({ role: "assistant", content: r.content, tool_calls: r.calls });
    used = true;
    for (const c of r.calls) {
      const t = tools.find((x) => x.name === c.function.name);
      let out: string;
      if (!t) out = JSON.stringify({ error: "そのツールはありません" });
      else {
        let input: unknown;
        try { input = t.parse(c.function.arguments ?? {}); } catch { input = undefined; }
        out = input === undefined ? JSON.stringify({ error: "ツールの引数が正しくありません。直してもう一度呼んでください。" }) : String(await t.run(input as never));
      }
      const content = clip(commaNumbers(out));
      sources.push(content);
      messages.push({ role: "tool", tool_name: c.function.name, content });
    }
  }
  return "";
}

/** 決まった形（スキーマ）で答えさせる。形が崩れたとき、文章（writing）に中国語や元に無い数字が混ざったときは、1回だけやり直す */
export async function ollamaJson<T extends z.ZodType>(model: string, schema: T, p: { system?: string; user: string; images?: string[]; maxTokens: number; writing?: boolean }): Promise<{ value: z.infer<T>; unsure: string[] } | null> {
  const messages: OllamaMessage[] = [...(p.system ? [{ role: "system" as const, content: p.system }] : []), { role: "user", content: p.user, ...(p.images?.length ? { images: p.images } : {}) }];
  let spare: { value: z.infer<T>; unsure: string[] } | null = null;
  for (let i = 0; i < 2; i++) {
    const r = await chat({ model, messages, format: z.toJSONSchema(schema), options: { num_ctx: NUM_CTX, num_predict: p.maxTokens, temperature: i ? 0.4 : 0 } });
    if (r.cut) continue;
    try {
      const v = schema.safeParse(JSON.parse(clean(r.content)));
      if (!v.success) continue;
      const words = Object.values(v.data as object).map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("\n");
      const got = { value: v.data, unsure: p.writing ? unknownNumbers(words, [p.user]) : [] };
      if (!p.writing || (!got.unsure.length && !hasChinese(words))) return got;
      if (!spare || got.unsure.length <= spare.unsure.length) spare = got;
    } catch { /* JSON になっていない */ }
  }
  return spare;
}
