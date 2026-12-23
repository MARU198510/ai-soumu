import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat, betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import * as z from "zod/v4";
import { addCustomerNote, createCustomer, EXPENSE_ACCOUNTS, payrollSummary, profitLoss, salesSummary, searchCustomers, stockStatus, unpaidInvoices } from "./ai-data";
import { audit } from "./auth";
import { buildForecast, forecastBrief, parseScenario } from "./forecast-data";
import { buildStockPlan, parsePlanSettings } from "./stock-plan-data";
import { todayStr } from "./format";
import type { Session } from "./session";

export const AI_MODEL = "claude-opus-5-5";
// 安全上の理由で断られた場合は、API 側で別のモデルに自動で切り替える
const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };

/** APIキーが設定されているか（未設定なら画面で設定方法を案内する） */
export const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

let _client: Anthropic | null = null;
const client = () => (_client ??= new Anthropic());

/** API エラーを利用者向けの日本語にする */
export function aiErrorMessage(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "AIのAPIキーが正しくありません。設定を確認してください。";
  if (e instanceof Anthropic.RateLimitError) return "AIが混み合っています。少し待ってからもう一度お試しください。";
  if (e instanceof Anthropic.BadRequestError) return "AIへの依頼内容に問題がありました（ファイルが大きすぎる・形式が違うなど）。";
  if (e instanceof Anthropic.APIConnectionError) return "AIに接続できませんでした。ネットワークを確認してください。";
  if (e instanceof Anthropic.APIError) return `AIでエラーが起きました（${e.status ?? "不明"}）。時間をおいてお試しください。`;
  return "AIの処理中にエラーが起きました。";
}

const json = (v: unknown) => JSON.stringify(v);

export type ChatTurn = { role: "user" | "assistant"; text: string };
export type ChatResult = { text: string; links: { label: string; href: string }[] };

/** AIアシスタント：会社のデータを集計したり、顧客を登録したりする */
export async function runAssistant(s: Session, history: ChatTurn[]): Promise<ChatResult> {
  const cid = s.cid;
  const links: ChatResult["links"] = [];
  const tools = [
    betaZodTool({
      name: "sales_summary",
      description: "月別の売上（請求書とレジの合計、税抜）と、期間内の売上上位の顧客を返す。期間を省略すると直近6か月。",
      inputSchema: z.object({
        from: z.string().optional().describe("開始月 YYYY-MM"),
        to: z.string().optional().describe("終了月 YYYY-MM"),
      }),
      run: async (a) => json(await salesSummary(cid, a.from, a.to)),
    }),
    betaZodTool({
      name: "unpaid_invoices",
      description: "まだ入金されていない請求書の一覧（期限切れかどうかを含む）。",
      inputSchema: z.object({}),
      run: async () => json(await unpaidInvoices(cid)),
    }),
    betaZodTool({
      name: "search_customers",
      description: "顧客を会社名・担当者・業種で検索し、請求額・未入金額・最近の対応履歴を返す。空文字なら全顧客（最大10件）。",
      inputSchema: z.object({ query: z.string().describe("検索語") }),
      run: async (a) => json(await searchCustomers(cid, a.query)),
    }),
    betaZodTool({
      name: "stock_status",
      description: "商品の在庫数（倉庫別）、発注点、仕入先を返す。",
      inputSchema: z.object({ only_low: z.boolean().describe("true なら発注点以下の商品だけ") }),
      run: async (a) => json(await stockStatus(cid, a.only_low)),
    }),
    betaZodTool({
      name: "stock_plan",
      description: "在庫の最適化：商品ごとの1日平均の販売数、在庫が何日もつか、提案の発注点、今発注すべき数、多すぎる在庫・動きのない在庫を返す。",
      inputSchema: z.object({}),
      run: async () => {
        const p = await buildStockPlan(cid, parsePlanSettings({}));
        if (!links.some((l) => l.href === "/inventory/plan")) links.push({ label: "在庫の最適化を開く", href: "/inventory/plan" });
        return json({
          settings: { serviceLevelPct: p.settings.level, coverDays: p.settings.cover }, summary: p.summary,
          products: p.rows.map((r) => ({ code: r.code, name: r.name, supplier: r.supplier, leadDays: r.leadDays, stock: r.stock, onOrder: r.onOrder, dailySales: r.daily, daysLeft: r.daysLeft, currentReorderPoint: r.reorderAt, suggestedReorderPoint: r.reorderPoint, orderNow: r.orderQty, excess: r.excess, status: r.status })),
        });
      },
    }),
    betaZodTool({
      name: "payroll_summary",
      description: "確定済みの給与の集計（総支給・控除・差引支給・残業）。月を省略すると最新の確定月。",
      inputSchema: z.object({ year_month: z.string().optional().describe("YYYY-MM") }),
      run: async (a) => json(await payrollSummary(cid, a.year_month)),
    }),
    betaZodTool({
      name: "profit_loss",
      description: "会計帳簿から期間の売上・費用・利益を勘定科目別に返す。期間を省略すると直近6か月。",
      inputSchema: z.object({
        from: z.string().optional().describe("開始月 YYYY-MM"),
        to: z.string().optional().describe("終了月 YYYY-MM"),
      }),
      run: async (a) => json(await profitLoss(cid, a.from, a.to)),
    }),
    betaZodTool({
      name: "forecast",
      description: "売上の予測（今月から6か月、80%の幅つき）と資金繰り表（月ごとの入金・出金・月末残高、資金不足の警告）を返す。「もしも」の条件（売上の増減%、入金の遅れ日数、臨時の支出や借入）も試せる。",
      inputSchema: z.object({
        sales_pct: z.number().optional().describe("売上の増減（%）。例 -20"),
        delay_days: z.number().optional().describe("入金の遅れ（日）"),
        extra_out: z.number().optional().describe("臨時の支出（円）"),
        extra_out_month: z.number().optional().describe("臨時の支出の月（0=今月、1=来月…5）"),
        extra_in: z.number().optional().describe("借入など臨時の入金（円）"),
        extra_in_month: z.number().optional().describe("臨時の入金の月（0=今月…5）"),
      }),
      run: async (a) => {
        const v = (x?: number) => (x === undefined ? undefined : String(x));
        const sc = parseScenario({ sales: v(a.sales_pct), delay: v(a.delay_days), out: v(a.extra_out), outm: v(a.extra_out_month), in: v(a.extra_in), inm: v(a.extra_in_month) });
        if (!links.some((l) => l.href === "/forecast")) links.push({ label: "売上・資金繰りの予測を開く", href: "/forecast" });
        return json(forecastBrief(await buildForecast(cid, sc)));
      },
    }),
    betaZodTool({
      name: "create_customer",
      description: "新しい顧客を登録する。利用者がはっきり登録を頼んだときだけ使う。",
      inputSchema: z.object({
        name: z.string().describe("会社名"),
        contact: z.string().optional().describe("担当者名"),
        email: z.string().optional(),
        phone: z.string().optional(),
        address: z.string().optional(),
        industry: z.string().optional().describe("業種"),
        memo: z.string().optional(),
      }),
      run: async (a) => {
        const r = await createCustomer(cid, a);
        if ("ok" in r && r.ok) {
          await audit(s, "AIで顧客を追加", r.name);
          links.push({ label: `${r.name} を開く`, href: r.url });
        }
        return json(r);
      },
    }),
    betaZodTool({
      name: "add_customer_note",
      description: "顧客に対応履歴（電話・訪問・メール・メモ）を追加する。利用者が記録を頼んだときだけ使う。",
      inputSchema: z.object({
        customer_name: z.string().describe("会社名（部分一致）"),
        kind: z.enum(["電話", "訪問", "メール", "メモ"]),
        body: z.string().describe("内容"),
      }),
      run: async (a) => {
        const r = await addCustomerNote(cid, a.customer_name, a.kind, a.body, s.name);
        if ("ok" in r && r.ok) {
          await audit(s, "AIで対応履歴を追加", r.customer);
          links.push({ label: `${r.customer} を開く`, href: r.url });
        }
        return json(r);
      },
    }),
  ];

  const system = [
    "あなたは中小企業向け業務システム「AI総務」のアシスタントです。利用者は会社の管理者です。",
    "売上・入金・顧客・在庫・給与・損益・今後の売上や資金繰りの予測について、必ずツールで実際のデータを取ってから答えてください。数字を推測で作らないでください。",
    "金額は「1,234,567円」のように書き、税抜か税込かを添えてください。",
    "回答は日本語で、結論を先に、短く。表が役立つときはMarkdownの表を使ってください。",
    "顧客の登録や対応履歴の追加は、利用者がはっきり頼んだときだけ行い、行ったら何を登録したかを伝えてください。",
    "それ以外の登録・変更・削除（請求書の発行、給与の確定など）はできません。該当する画面で行うよう案内してください。",
  ].join("\n");

  const messages = history.slice(-20).map((t) => ({ role: t.role, content: t.text }));
  const final = await client().beta.messages.toolRunner({
    model: AI_MODEL,
    max_tokens: 16000,
    max_iterations: 8,
    output_config: { effort: "medium" },
    ...FALLBACK,
    system: `${system}\n今日の日付: ${todayStr()}`,
    tools,
    messages,
  });
  if (final.stop_reason === "refusal") return { text: "この依頼にはお答えできません。", links };
  const text = final.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
  return { text: text || "うまく答えられませんでした。聞き方を変えてお試しください。", links };
}

/* ---------- 請求書・領収書の読み取り ---------- */

const InvoiceSchema = z.object({
  vendor: z.string().describe("発行元（請求元）の会社名"),
  registration_number: z.string().describe("インボイス登録番号（T+13桁）。なければ空文字"),
  invoice_number: z.string().describe("請求書番号。なければ空文字"),
  issue_date: z.string().describe("発行日 YYYY-MM-DD。不明なら空文字"),
  due_date: z.string().describe("支払期限 YYYY-MM-DD。不明なら空文字"),
  subtotal: z.number().describe("税抜合計（円）"),
  tax: z.number().describe("消費税額（円）"),
  total: z.number().describe("税込合計（円）"),
  subtotal_reduced: z.number().describe("税抜合計のうち軽減税率8%対象の分（円）。なければ0"),
  tax_reduced: z.number().describe("消費税額のうち軽減税率8%の分（円）。なければ0"),
  lines: z.array(z.object({ description: z.string(), quantity: z.number(), unit_price: z.number(), amount: z.number() })),
  account_code: z.enum(EXPENSE_ACCOUNTS.map((a) => a.code) as [string, ...string[]]).describe("最も当てはまる勘定科目コード"),
  notes: z.string().describe("読み取りで気になった点（不鮮明な箇所や合計の不一致など）。なければ空文字"),
});
export type ReadInvoice = z.infer<typeof InvoiceSchema>;

export const OCR_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"] as const;

/** 請求書・領収書の画像やPDFから項目を読み取る */
export async function readInvoiceFile(data: Buffer, mediaType: (typeof OCR_TYPES)[number]): Promise<ReadInvoice> {
  const b64 = data.toString("base64");
  const file =
    mediaType === "application/pdf"
      ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } } as const)
      : ({ type: "image", source: { type: "base64", media_type: mediaType, data: b64 } } as const);
  const accounts = EXPENSE_ACCOUNTS.map((a) => `${a.code}=${a.name}`).join("、");
  const res = await client().beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 16000,
    ...FALLBACK,
    messages: [{
      role: "user",
      content: [
        file,
        { type: "text", text: `この請求書（または領収書）から項目を読み取ってください。金額は円の整数。勘定科目は次から選んでください: ${accounts}。商品の仕入なら141です。` },
      ],
    }],
    output_config: { format: betaZodOutputFormat(InvoiceSchema) },
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("読み取れませんでした。");
  return res.parsed_output;
}

/* ---------- メール文面の作成 ---------- */

const MailSchema = z.object({ subject: z.string(), body: z.string() });
export type MailDraft = z.infer<typeof MailSchema>;

export async function draftEmail(p: { purpose: string; tone: string; company: string; sender: string; to?: string; facts: string; request: string }): Promise<MailDraft> {
  const res = await client().beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 4000,
    output_config: { effort: "low", format: betaZodOutputFormat(MailSchema) },
    ...FALLBACK,
    system: "日本のビジネスメールの文面を作ります。宛名、あいさつ、本文、結び、署名の順で、自然で失礼のない日本語にしてください。事実として渡された金額・日付・番号だけを使い、無い情報を作らないでください。不明な箇所は【 】で空欄にしてください。",
    messages: [{
      role: "user",
      content: [
        `目的: ${p.purpose}`,
        `文体: ${p.tone}`,
        `送信者: ${p.company} ${p.sender}`,
        p.to ? `宛先: ${p.to}` : "宛先: 【宛先】",
        p.facts ? `使ってよい事実:\n${p.facts}` : "",
        p.request ? `追加の要望: ${p.request}` : "",
      ].filter(Boolean).join("\n"),
    }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("文面を作れませんでした。");
  return res.parsed_output;
}

/* ---------- 売上・資金繰り予測の解説 ---------- */

const ForecastNoteSchema = z.object({
  summary: z.string().describe("全体の見通しを2〜3文で"),
  points: z.array(z.object({ tone: z.enum(["good", "caution", "risk"]), text: z.string() })).describe("気づいた点（3〜5個）"),
  actions: z.array(z.string()).describe("今からできる具体的な打ち手（2〜4個）"),
});
export type ForecastNote = z.infer<typeof ForecastNoteSchema>;

export async function explainForecast(brief: unknown): Promise<ForecastNote> {
  const res = await client().beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 8000,
    output_config: { effort: "medium", format: betaZodOutputFormat(ForecastNoteSchema) },
    ...FALLBACK,
    system: [
      "あなたは中小企業の経営者を支える財務アドバイザーです。業務システム「AI総務」が計算した売上予測と資金繰り表を、経営者にわかりやすく解説します。",
      "渡されたデータの数字だけを使い、数字を作らないでください。金額は「123万円」のように丸めてかまいません。",
      "資金が足りなくなる月や、安全の目安（1か月分の支出）を下回る月があれば最優先で伝えてください。",
      "予測には幅があることを踏まえ、断定しすぎないでください。専門用語は避け、短い日本語で書いてください。",
    ].join("\n"),
    messages: [{ role: "user", content: `次の予測データを解説してください。\n${JSON.stringify(brief)}` }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("解説を作れませんでした。");
  return res.parsed_output;
}
