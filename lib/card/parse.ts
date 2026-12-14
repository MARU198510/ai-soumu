/**
 * クレジットカードの利用明細CSVの読み取り（AIは使わない）
 * - 三井住友カード（Vpass）・JCB（MyJCB）・楽天カード（楽天e-NAVI）・アメックス・セゾン（Netアンサー）・
 *   イオン・dカード・PayPayカード・エポス・オリコ・ビューカードなど、列名から自動で判定
 * - 判定できないときは列番号を指定
 */
import { decodeText, parseAmount, parseCsv, parseDate, ParseError } from "../bank/parse";

export { ParseError };

export type CardRow = {
  date: Date; // 利用日（日本時間の0時）
  amount: number; // 利用金額（返品・取消はマイナス）
  payAmount: number; // この請求で支払う金額
  payDate: Date | null; // 引落日（ファイルからわかる場合）
  merchant: string;
  userName: string | null;
  overseas: boolean;
  baseKey: string; // 利用日・金額・店名（同じ内容が2件あれば連番）
};
export type CardFile = {
  issuer: string | null; // ファイルから推定したカード会社
  txns: CardRow[];
  payDate: Date | null; // 引落日（ファイル全体）
  total: number | null; // 今回の請求額（ファイルに書いてあれば）
  last4: string | null;
  warnings: string[];
};
export type CardMapping = { header?: number; date?: number; merchant?: number[]; amount?: number; pay?: number };

/** カード会社ごとの既定値（銀行明細の摘要に出る言葉・ふつうの引落日） */
export const ISSUERS: Record<string, { label: string; detect: RegExp; bank: string[]; payDay: number }> = {
  smbc: { label: "三井住友カード", detect: /三井住友|SMBC|Vpass|ＳＭＢＣ/i, bank: ["ミツイスミトモカ-ド", "SMBC", "ミツイスミトモ"], payDay: 10 },
  jcb: { label: "JCBカード", detect: /JCB|ＪＣＢ|MyJCB/i, bank: ["JCB", "ジエ-シ-ビ-"], payDay: 10 },
  rakuten: { label: "楽天カード", detect: /楽天|enavi|rakuten/i, bank: ["ラクテンカ-ド", "ラクテンKC", "楽天カード"], payDay: 27 },
  amex: { label: "アメリカン・エキスプレス", detect: /アメリカン・?エキスプレス|American Express|AMEX/i, bank: ["アメリカンエキスプレス", "アメツクス", "AMEX", "アメツクスカ-ド"], payDay: 10 },
  saison: { label: "セゾンカード", detect: /セゾン|SAISON|Netアンサー/i, bank: ["セゾン", "クレデイセゾン", "CSセゾン"], payDay: 4 },
  aeon: { label: "イオンカード", detect: /イオン|AEON/i, bank: ["イオンクレジツト", "イオンカ-ド", "イオンフイナンシヤル"], payDay: 2 },
  dcard: { label: "dカード", detect: /dカード|ｄカード|ドコモ|docomo/i, bank: ["ドコモカ-ド", "Dカ-ド", "ドコモフイナンス"], payDay: 10 },
  paypay: { label: "PayPayカード", detect: /PayPay/i, bank: ["ペイペイカ-ド", "PAYPAYカ-ド", "ワイジエイカ-ド"], payDay: 27 },
  epos: { label: "エポスカード", detect: /エポス|EPOS/i, bank: ["エポスカ-ド", "EPOS"], payDay: 27 },
  orico: { label: "オリコカード", detect: /オリコ|Orico/i, bank: ["オリコ", "オリエントコ-ポ"], payDay: 27 },
  view: { label: "ビューカード", detect: /ビューカード|VIEW/i, bank: ["ビユ-カ-ド", "VIEWカ-ド"], payDay: 4 },
  mufg: { label: "三菱UFJカード", detect: /三菱UFJ|ＭＵＦＧ|MUFG|DCカード|NICOS|ニコス/i, bank: ["ミツビシUFJニコス", "MUFGカ-ド", "ニコス", "DCカ-ド"], payDay: 10 },
  other: { label: "そのほかのカード", detect: /$^/, bank: [], payDay: 0 },
};

export function detectIssuer(text: string): string | null {
  for (const [k, v] of Object.entries(ISSUERS)) if (k !== "other" && v.detect.test(text)) return k;
  return null;
}

const H = {
  date: /^(ご)?利用日|ご利用年月日|利用年月日|ご利用日付|取引日|売上日|^日付$|^年月日$/,
  notDate: /データ処理日|支払日|引落|計上日|入力日/,
  merchant: /利用店|ご利用先|ご利用内容|ご利用場所|店名|加盟店|利用先|商品名|ご利用明細|^内容$|^摘要$|ご利用店/,
  amount: /^(ご)?利用金額|ご利用額|^金額|^請求金額|^ご請求金額|^お取引金額/,
  payMonth: /^(\d{1,2})月支払(い)?金額/,
  pay: /(今回|今月)(お)?支払(い)?金額|^(お)?支払(い)?金額|^お支払い?額|^今回(ご)?請求額/,
  payDate: /(お)?支払日|引落日|お引落し日|振替日/,
  user: /利用者|本人・?家族|ご利用者|カード名義/,
  overseas: /国内.?海外|海外/,
};

/** 見出しの並びからカード会社を推定する */
function bySignature(header: string[]): string | null {
  const h = header.join(",");
  if (/ご利用先など/.test(h) && /訂正サイン/.test(h)) return "jcb";
  if (/データ処理日/.test(h) && /ご利用内容/.test(h)) return "amex";
  if (/利用店名・商品名/.test(h) && /\d+月支払金額/.test(h)) return "rakuten";
  if (/締前入金区分/.test(h)) return "saison";
  return null;
}

/** 明細の上にある「お支払日」「今回のご請求額」などを読む */
function preamble(rows: string[][], upto: number, now: Date) {
  let payDate: Date | null = null, total: number | null = null, last4: string | null = null;
  for (const r of rows.slice(0, Math.max(0, upto))) {
    r.forEach((c, i) => {
      const val = () => r.slice(i + 1).find((x) => x) ?? "";
      if (!payDate && H.payDate.test(c)) payDate = parseDate(c.replace(/^.*?(支払日|引落日|振替日)[:：\s]*/, ""), now) ?? parseDate(val(), now);
      if (total === null && /(今回|今月)?(の)?(ご)?請求(金)?額|お支払(い)?金額(合計)?|お支払総額/.test(c)) total = parseAmount(c.replace(/^\D*/, "")) ?? parseAmount(val());
      const m = c.match(/[\d*＊xX]{4}[-\s]?[\d*＊xX]{4}[-\s]?[\d*＊xX]{4}[-\s]?(\d{4})/);
      if (!last4 && m) last4 = m[1];
    });
  }
  return { payDate: payDate as Date | null, total: total as number | null, last4: last4 as string | null };
}

type Detected = CardMapping & { header: number; user?: number; overseas?: number; payDateCol?: number; payMonth?: number };

function detect(rows: string[][]): Detected | null {
  for (let h = 0; h < Math.min(rows.length, 40); h++) {
    const r = rows[h];
    const find = (re: RegExp, not?: RegExp) => r.findIndex((c) => re.test(c) && !(not && not.test(c)));
    const date = find(H.date, H.notDate);
    const amount = find(H.amount, /手数料|支払/);
    if (date < 0 || amount < 0) continue;
    const merchant = r.map((c, i) => (H.merchant.test(c) && i !== date && i !== amount ? i : -1)).filter((i) => i >= 0);
    const pm = r.findIndex((c) => H.payMonth.test(c));
    const pay = pm >= 0 ? pm : find(H.pay, /手数料|総額|残高/);
    const payDateCol = find(H.payDate, /金額/);
    const user = find(H.user);
    const overseas = find(H.overseas);
    const payMonth = pm >= 0 ? Number(r[pm].match(H.payMonth)![1]) : undefined;
    return { header: h, date, amount, merchant, pay: pay >= 0 && pay !== amount ? pay : undefined, payDateCol: payDateCol >= 0 ? payDateCol : undefined, user: user >= 0 ? user : undefined, overseas: overseas >= 0 ? overseas : undefined, payMonth };
  }
  return null;
}

/** 三井住友カード（Vpass）のCSVは見出しがない：利用日, 利用店名, 利用金額, 支払区分, 今回回数, 今回支払金額, 備考 */
function detectNoHeader(rows: string[][], now: Date): Detected | null {
  const data = rows.filter((r) => r.length >= 3 && parseDate(r[0], now) && parseAmount(r[2]) !== null);
  if (data.length < 1 || data.length < rows.length / 3) return null;
  const firstData = rows.findIndex((r) => r.length >= 3 && parseDate(r[0], now) && parseAmount(r[2]) !== null);
  const hasPay = data.every((r) => r.length >= 6);
  return { header: firstData - 1, date: 0, merchant: [1], amount: 2, pay: hasPay ? 5 : undefined };
}

/** カードの支払ではない行（アメックスの「お支払いありがとうございます」、合計行など） */
const NOT_PURCHASE = /お支払い?ありがとう|口座振替|ご入金|入金ありがとう|^(お支払金額)?合計$|^小計$|^総合計|前回(ご)?請求|繰越/;

/** 引落月だけわかるとき（楽天の「2月支払金額」）の年を決める */
function payDateFromMonth(month: number, lastUse: Date, payDay: number) {
  const j = new Date(lastUse.getTime() + 9 * 3600_000);
  const y = j.getUTCFullYear() + (month < j.getUTCMonth() + 1 ? 1 : 0);
  const days = new Date(Date.UTC(y, month, 0)).getUTCDate();
  return new Date(Date.UTC(y, month - 1, Math.min(payDay || 27, days)) - 9 * 3600_000);
}

export function parseCardRows(rows: string[][], opts: { mapping?: CardMapping; now?: Date; issuerHint?: string | null } = {}): CardFile {
  const now = opts.now ?? new Date();
  const mapping = opts.mapping && opts.mapping.date !== undefined && opts.mapping.amount !== undefined ? ({ header: -1, ...opts.mapping } as Detected) : null;
  const m = mapping ?? detect(rows) ?? detectNoHeader(rows, now);
  if (!m || m.date === undefined || m.amount === undefined) {
    const sample = rows.slice(0, 3).map((r) => r.map((c, i) => `${i + 1}:${c.slice(0, 12)}`).join("  ")).join("\n");
    throw new ParseError(`明細の列（利用日・利用店名・利用金額）を見つけられませんでした。「列を指定する」で列番号を入力してください。\nファイルの先頭：\n${sample}`);
  }
  const head = rows.slice(0, Math.max(0, m.header + 1));
  const issuer = opts.issuerHint ?? detectIssuer(head.flat().join(" ")) ?? bySignature(rows[m.header] ?? []);
  const pre = preamble(rows, m.header + 1, now);
  const warnings: string[] = [];
  const txns: CardRow[] = [];
  const seen = new Map<string, number>();
  let skipped = 0;
  for (let i = m.header + 1; i < rows.length; i++) {
    const r = rows[i];
    const date = parseDate(r[m.date] ?? "", now);
    if (!date) { if ((r[m.date] ?? "").trim() && r.some((c) => /\d/.test(c)) && !r.some((c) => NOT_PURCHASE.test(c))) skipped++; continue; }
    const merchant = (m.merchant?.length ? m.merchant : []).map((j) => r[j] ?? "").filter((c) => c && !/^[-ー－]$/.test(c)).join(" ").replace(/\s+/g, " ").trim() || "（店名なし）";
    if (NOT_PURCHASE.test(merchant)) continue;
    const amount = parseAmount(r[m.amount] ?? "");
    if (amount === null || amount === 0) { skipped++; continue; }
    const p = m.pay !== undefined ? parseAmount(r[m.pay] ?? "") : null;
    const payAmount = p === null ? amount : amount < 0 && p > 0 ? -p : p;
    const payDate = m.payDateCol !== undefined ? parseDate(r[m.payDateCol] ?? "", now) : null;
    const userName = m.user !== undefined ? (r[m.user] || null) : null;
    const overseas = m.overseas !== undefined ? /海外/.test(r[m.overseas] ?? "") : false;
    const base = `${date.toISOString().slice(0, 10)}|${amount}|${merchant}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    txns.push({ date, amount, payAmount, payDate, merchant: merchant.slice(0, 200), userName, overseas, baseKey: `${base}|${n}` });
  }
  if (skipped) warnings.push(`金額や日付が読めない ${skipped} 行は飛ばしました`);
  if (!txns.length) throw new ParseError("取り込める明細がありませんでした。列の指定やファイルを確認してください。");
  let payDate = pre.payDate;
  if (!payDate && m.payMonth) {
    const lastUse = txns.reduce((a, t) => (t.date > a ? t.date : a), txns[0].date);
    payDate = payDateFromMonth(m.payMonth, lastUse, ISSUERS[issuer ?? "other"]?.payDay ?? 27);
  }
  const sum = txns.reduce((a, t) => a + t.payAmount, 0);
  if (pre.total !== null && pre.total !== sum) warnings.push(`ファイルの請求額（${pre.total.toLocaleString()}円）と明細の合計（${sum.toLocaleString()}円）が合いません。手数料や前回の繰越が含まれている可能性があります`);
  return { issuer, txns, payDate, total: pre.total, last4: pre.last4, warnings };
}

/** ファイルを読み取る */
export function parseCardStatement(buf: Uint8Array, opts: { mapping?: CardMapping; now?: Date; fileName?: string } = {}): CardFile {
  const text = decodeText(buf);
  const rows = parseCsv(text);
  const r = parseCardRows(rows, { mapping: opts.mapping, now: opts.now });
  return { ...r, issuer: r.issuer ?? (opts.fileName ? detectIssuer(opts.fileName) : null) };
}
