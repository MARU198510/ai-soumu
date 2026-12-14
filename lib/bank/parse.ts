/**
 * 銀行の入出金明細ファイルの読み取り（AIは使わない）
 * - 全銀協の「入出金取引明細」形式（1件200バイトの固定長、Shift_JIS）
 * - 各銀行のネットバンキングからダウンロードできるCSV（列名から自動で判定。判定できないときは列番号を指定）
 */

export type ParsedTxn = {
  date: Date; // 日本時間の0時
  amount: number; // 入金はプラス、出金はマイナス
  description: string;
  balance: number | null; // 取引後の残高
  key: string; // 重複取り込みを防ぐためのキー
};
export type ParsedFile = {
  format: "zengin" | "csv";
  txns: ParsedTxn[];
  bankName?: string;
  branchName?: string;
  kind?: string;
  number?: string;
  holder?: string;
  closingBalance?: number | null; // ファイルの最後の時点の残高
  warnings: string[];
};
export type Mapping = { header?: number; date?: number; deposit?: number; withdrawal?: number; amount?: number; type?: number; desc?: number[]; balance?: number };

export class ParseError extends Error {}

/* ── 文字コード ── */
export function decodeText(buf: Uint8Array): string {
  let s: string;
  try {
    s = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    s = new TextDecoder("shift_jis").decode(buf);
  }
  return s.replace(/^﻿/, "");
}

/* ── 日付 ── */
const jst = (y: number, m: number, d: number) => {
  if (!(y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const t = new Date(Date.UTC(y, m - 1, d) - 9 * 3600_000);
  return new Date(t.getTime() + 9 * 3600_000).getUTCDate() === d ? t : null;
};
const ERA: Record<string, number> = { R: 2018, 令和: 2018, H: 1988, 平成: 1988 };

/** 和暦の6桁（YYMMDD）。令和か西暦下2桁かは近い年で判断 */
export function yymmdd(s: string, now = new Date()): Date | null {
  if (!/^\d{6}$/.test(s)) return null;
  const yy = +s.slice(0, 2), m = +s.slice(2, 4), d = +s.slice(4, 6);
  const cy = now.getUTCFullYear();
  const cands = [2018 + yy, 2000 + yy].filter((y) => y >= cy - 6 && y <= cy + 1);
  return cands.length ? jst(cands[0], m, d) : null;
}

export function parseDate(raw: string, now = new Date()): Date | null {
  const s = raw.trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\s+\d{1,2}:\d{2}(:\d{2})?$/, "");
  let m = s.match(/^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?$/);
  if (m) return jst(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return jst(+m[1], +m[2], +m[3]);
  m = s.match(/^(R|H|令和|平成)\s*(\d{1,2})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?$/);
  if (m) return jst(ERA[m[1]] + +m[2], +m[3], +m[4]);
  if (/^\d{6}$/.test(s)) return yymmdd(s, now);
  return null;
}

/* ── 金額 ── */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，¥￥円\s]/g, "");
  if (!s || s === "-" || s === "ー") return null;
  let neg = false;
  if (/^[-△▲−]/.test(s)) { neg = true; s = s.slice(1); }
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s));
  return neg ? -n : n;
}

/* ── CSV ── */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  const sep = (text.split(/\r?\n/, 5).join("").match(/\t/g)?.length ?? 0) > (text.split(/\r?\n/, 5).join("").match(/,/g)?.length ?? 0) ? "\t" : ",";
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c));
}

const H = {
  date: /^(日付|取引日|お取引日|年月日|勘定日|取扱日|取引日付|日時|お取引日付|入出金日|date)$|日付|年月日/i,
  deposit: /入金|お預り|預り|お預入|預入|預け入れ|受入|お受取|受取金額/,
  withdrawal: /出金|お引出|お引き出し|引出|払出|お支払|支払金額|引落/,
  amount: /^(金額|取引金額|お取引金額|入出金額|amount)/i,
  type: /^(入出金区分|入払区分|区分|取引区分|種別|入出金)$/,
  desc: /摘要|内容|お取引内容|取引名|お取引先|取引先|振込依頼人|依頼人|メモ|備考|明細|詳細|ご依頼人|説明/,
  balance: /残高/,
};

function detect(rows: string[][]): Mapping | null {
  for (let h = 0; h < Math.min(rows.length, 30); h++) {
    const r = rows[h];
    const find = (re: RegExp, not?: RegExp) => r.findIndex((c) => re.test(c) && !(not && not.test(c)));
    const date = find(H.date, /起算|時刻/);
    if (date < 0) continue;
    const balance = find(H.balance);
    const deposit = find(H.deposit, /残高|区分|日/);
    const withdrawal = find(H.withdrawal, /残高|区分|日/);
    const amount = find(H.amount);
    const type = find(H.type);
    const desc = r.map((c, i) => (H.desc.test(c) && i !== date && i !== deposit && i !== withdrawal && i !== balance ? i : -1)).filter((i) => i >= 0);
    // 「入出金」1列に金額が入っている銀行もある
    if (deposit >= 0 && withdrawal >= 0 && deposit !== withdrawal) return { header: h, date, deposit, withdrawal, desc, balance: balance >= 0 ? balance : undefined };
    if (amount >= 0) return { header: h, date, amount, type: type >= 0 ? type : undefined, desc, balance: balance >= 0 ? balance : undefined };
  }
  return null;
}

const IN_WORD = /入金|預入|お預り|受入|入/;

export function parseCsvRows(rows: string[][], mapping?: Mapping, now = new Date()): ParsedFile {
  const m = mapping && mapping.date !== undefined ? mapping : detect(rows);
  if (!m || m.date === undefined) {
    const sample = rows.slice(0, 3).map((r) => r.map((c, i) => `${i + 1}:${c.slice(0, 12)}`).join("  ")).join("\n");
    throw new ParseError(`明細の列（日付・入金・出金など）を見つけられませんでした。「列を指定する」で列番号を入力してください。\nファイルの先頭：\n${sample}`);
  }
  const warnings: string[] = [];
  const txns: ParsedTxn[] = [];
  const seen = new Map<string, number>();
  let skipped = 0;
  for (let i = (m.header ?? -1) + 1; i < rows.length; i++) {
    const r = rows[i];
    const date = parseDate(r[m.date] ?? "", now);
    if (!date) { if (r.some((c) => /\d/.test(c))) skipped++; continue; }
    let amount: number | null = null;
    if (m.deposit !== undefined || m.withdrawal !== undefined) {
      const dep = m.deposit !== undefined ? parseAmount(r[m.deposit] ?? "") : null;
      const wd = m.withdrawal !== undefined ? parseAmount(r[m.withdrawal] ?? "") : null;
      if (dep) amount = Math.abs(dep);
      else if (wd) amount = -Math.abs(wd);
    } else if (m.amount !== undefined) {
      const a = parseAmount(r[m.amount] ?? "");
      if (a !== null && a !== 0) {
        if (m.type !== undefined) {
          const t = r[m.type] ?? "";
          amount = /出|払|引|支/.test(t) ? -Math.abs(a) : IN_WORD.test(t) ? Math.abs(a) : a;
        } else amount = a;
      }
    }
    if (amount === null || amount === 0) { skipped++; continue; }
    const description = (m.desc ?? []).map((j) => r[j] ?? "").filter((c) => c && !/^[-ー－]$/.test(c)).join(" ").replace(/\s+/g, " ").trim() || "（摘要なし）";
    const balance = m.balance !== undefined ? parseAmount(r[m.balance] ?? "") : null;
    const base = `c|${date.toISOString().slice(0, 10)}|${amount}|${description}|${balance ?? ""}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    txns.push({ date, amount, description, balance, key: `${base}|${n}` });
  }
  if (skipped) warnings.push(`金額や日付が読めない ${skipped} 行は飛ばしました`);
  if (!txns.length) throw new ParseError("取り込める明細がありませんでした。列の指定やファイルを確認してください。");
  // 新しい順に並んでいるファイルもあるので、ファイルの並び順で最後の取引の残高を使う
  const ascending = txns[0].date <= txns[txns.length - 1].date;
  const closing = (ascending ? txns[txns.length - 1] : txns[0]).balance;
  return { format: "csv", txns, closingBalance: closing, warnings };
}

/* ── 全銀協 入出金取引明細（固定長200バイト） ── */
const sjis = new TextDecoder("shift_jis");
const field = (rec: Uint8Array, from: number, len: number) => sjis.decode(rec.subarray(from - 1, from - 1 + len)).trim();
const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : 0);
const KIND: Record<string, string> = { "1": "普通", "2": "当座", "4": "貯蓄", "9": "その他" };
const TX_KIND: Record<string, string> = { "10": "現金", "11": "振込", "12": "他店券入金", "13": "交換", "14": "振替", "18": "その他", "19": "訂正" };

function zenginRecords(buf: Uint8Array): Uint8Array[] | null {
  const lines: Uint8Array[] = [];
  let s = 0;
  for (let i = 0; i <= buf.length; i++) {
    if (i === buf.length || buf[i] === 0x0a || buf[i] === 0x0d) {
      if (i > s) lines.push(buf.subarray(s, i));
      s = i + 1;
    }
  }
  const recs = lines.length > 1 ? lines : buf.length % 200 === 0 ? Array.from({ length: buf.length / 200 }, (_, i) => buf.subarray(i * 200, i * 200 + 200)) : lines;
  if (!recs.length || recs.some((r) => r.length !== 200)) return null;
  if (recs[0][0] !== 0x31 || recs.some((r) => r[0] < 0x31 || r[0] > 0x39)) return null;
  return recs;
}

export function isZengin(buf: Uint8Array) {
  return zenginRecords(buf) !== null;
}

export function parseZengin(buf: Uint8Array, now = new Date()): ParsedFile {
  const recs = zenginRecords(buf);
  if (!recs) throw new ParseError("全銀形式（1件200バイト）のファイルとして読めませんでした");
  const out: ParsedFile = { format: "zengin", txns: [], warnings: [] };
  let bal: number | null = null;
  for (const r of recs) {
    const kind = String.fromCharCode(r[0]);
    if (kind === "1") {
      out.bankName = field(r, 27, 15);
      out.branchName = field(r, 45, 15);
      out.kind = KIND[field(r, 63, 1)] ?? undefined;
      out.number = field(r, 64, 10).replace(/^0+(?=\d{7})/, "");
      out.holder = field(r, 74, 40);
      const sign = field(r, 114, 1) === "2" ? -1 : 1; // 2 = 貸越
      const before = field(r, 116, 14);
      bal = /^\d+$/.test(before) ? sign * Number(before) : null;
    } else if (kind === "2") {
      const ref = field(r, 2, 8);
      const date = yymmdd(field(r, 10, 6), now);
      const io = field(r, 22, 1);
      const tk = field(r, 23, 2);
      const amt = num(field(r, 25, 12));
      if (!date || !amt) { out.warnings.push(`読めない明細を飛ばしました（照会番号 ${ref}）`); continue; }
      const amount = io === "2" ? -amt : amt;
      const payer = field(r, 82, 48);
      const memo = field(r, 160, 20);
      const edi = field(r, 180, 20);
      const description = [TX_KIND[tk] && !payer ? TX_KIND[tk] : "", payer, memo, edi].filter(Boolean).join(" ").replace(/\s+/g, " ").trim() || (TX_KIND[tk] ?? "（摘要なし）");
      if (bal !== null) bal += amount;
      out.txns.push({ date, amount, description, balance: bal, key: `z|${date.toISOString().slice(0, 10)}|${ref}|${amount}` });
    } else if (kind === "8") {
      const sign = field(r, 40, 1) === "2" ? -1 : 1;
      const after = field(r, 41, 14);
      if (/^\d+$/.test(after)) {
        const v = sign * Number(after);
        if (bal !== null && bal !== v) out.warnings.push("ファイルの最終残高と明細の合計が合いません");
        out.closingBalance = v;
        bal = v;
      }
    }
  }
  if (out.closingBalance === undefined) out.closingBalance = bal;
  if (!out.txns.length) throw new ParseError("このファイルには明細がありませんでした");
  return out;
}

/** ファイルを読み取る（形式は自動判定） */
export function parseStatement(buf: Uint8Array, mapping?: Mapping, now = new Date()): ParsedFile {
  if (isZengin(buf)) return parseZengin(buf, now);
  const text = decodeText(buf);
  return parseCsvRows(parseCsv(text), mapping, now);
}
