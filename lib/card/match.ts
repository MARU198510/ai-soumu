/** カード明細の仕訳の提案と、銀行明細の「カード代金」との照合（AIは使わない） */
import { norm, type Rule } from "../bank/match";

export type CardSuggestion = { accountCode: string; taxIncluded: boolean; taxRate?: number; ruleId?: string; sure: boolean; reason: string };

/** よくある利用先の初期ルール（会社ごとに覚えたルールが優先。上から順に見る） */
const CARD_BUILTIN: [string[], string, string][] = [
  // [利用店名に含まれる言葉, 勘定科目, 説明]
  [["AMAZON WEB SERVICES", "AWS", "GOOGLE", "MICROSOFT", "ADOBE", "ZOOM", "SLACK", "DROPBOX", "NOTION", "CANVA", "OPENAI", "CHATGPT", "ANTHROPIC", "CLAUDE", "GITHUB", "APPLE.COM", "ATLASSIAN", "SALESFORCE", "CHATWORK", "サイボウズ", "さくらインターネット", "エックスサーバー", "XSERVER", "お名前.COM", "ONAMAE", "CONOHA"], "641", "クラウドサービス・ソフトの利用料"],
  [["NTT", "ドコモ", "DOCOMO", "ソフトバンク", "SOFTBANK", "KDDI", "楽天モバイル", "ワイモバイル", "Y!MOBILE", "UQ", "IIJ", "OCN", "ビッグローブ", "BIGLOBE", "郵便", "日本郵便", "ヤマト運輸", "佐川急便"], "641", "通信費・送料"],
  [["JR", "ＪＲ", "SUICA", "PASMO", "ICOCA", "新幹線", "エクスプレス予約", "EX予約", "タクシー", "TAXI", "GO タクシー", "S.RIDE", "DIDI", "ETC", "NEXCO", "首都高", "高速道路", "ANA.CO.JP", "JAL", "全日空", "日本航空", "PEACH", "スカイマーク", "駐車", "パーキング", "PARKING", "タイムズ", "TIMES", "三井のリパーク", "ENEOS", "エネオス", "出光", "IDEMITSU", "コスモ石油", "SHELL", "ガソリン", "じゃらん", "楽天トラベル", "東横イン", "アパホテル", "ホテル", "HOTEL", "BOOKING.COM", "AGODA", "EXPEDIA", "高速バス", "メトロ", "地下鉄", "鉄道", "電鉄"], "671", "交通費・出張費"],
  [["東京電力", "関西電力", "中部電力", "九州電力", "東北電力", "電力", "東京ガス", "大阪ガス", "ガス代", "水道"], "631", "電気・ガス・水道"],
  [["スターバックス", "STARBUCKS", "ドトール", "タリーズ", "TULLY", "コメダ", "サンマルク", "カフェ", "CAFE", "喫茶", "ルノアール"], "682", "打ち合わせのカフェ"],
  [["書店", "BOOK", "紀伊國屋", "紀伊国屋", "丸善", "ジュンク堂", "TSUTAYA", "蔦屋", "日本経済新聞", "日経", "KINDLE", "新聞"], "691", "書籍・新聞"],
  [["AMAZON", "アマゾン", "ASKUL", "アスクル", "モノタロウ", "MONOTARO", "ヨドバシ", "ビックカメラ", "ヤマダ電機", "ケーズデンキ", "ダイソー", "セリア", "ニトリ", "カインズ", "コーナン", "DCM", "ロフト", "東急ハンズ", "ハンズ", "ドン・キホーテ", "無印良品", "IKEA", "イケア", "文具", "オフィスデポ", "カウネット", "楽天市場", "YAHOO", "ヤフー", "ミスミ"], "651", "事務用品・備品"],
].map(([words, code, label]) => [(words as string[]).map((w) => norm(w)).filter(Boolean), code as string, label as string]) as [string[], string, string][];

/** カード明細の勘定科目の提案 */
export function suggestCard(t: { merchant: string; amount: number; overseas?: boolean }, rules: Rule[]): CardSuggestion | null {
  const d = norm(t.merchant);
  // 海外での利用・海外のサービスは消費税がかからない（不課税）ものが多い
  const tax = !t.overseas;
  const rule = rules.find((r) => r.direction === "out" && r.keyword && d.includes(r.keyword));
  if (rule) return { accountCode: rule.accountCode, taxIncluded: rule.taxIncluded, taxRate: rule.taxRate, ruleId: rule.id, sure: !!rule.id, reason: "前回と同じ処理（覚えたルール）" };
  for (const [words, code, label] of CARD_BUILTIN) {
    if (words.some((w) => w.length >= 2 && d.includes(w))) return { accountCode: code, taxIncluded: tax, sure: false, reason: `よくある利用先（${label}）${t.overseas ? "・海外利用のため消費税なし" : ""}` };
  }
  return null;
}

/* ── 銀行明細の「カード代金」との照合 ── */

/** カードの引落し1回分（同じカード・同じ引落日の未精算の明細の合計） */
export type CardBill = { cardId: string; cardName: string; keywords: string[]; payDate: Date | null; total: number; count: number };

export type CardMatch = { cardId: string; cardName: string; payDate: Date | null; total: number; count: number; sure: boolean; reason: string };

const DAY = 86400_000;

/** 出金の明細に合うカードの引落しを探す */
export function matchCardPayment(t: { date: Date; amount: number; description: string }, bills: CardBill[]): CardMatch[] {
  if (t.amount >= 0) return [];
  const d = norm(t.description);
  const amt = -t.amount;
  const named = (b: CardBill) => b.keywords.some((k) => k.length >= 2 && d.includes(k));
  const near = (b: CardBill) => !b.payDate || Math.abs(t.date.getTime() - b.payDate.getTime()) <= 10 * DAY;
  const out: CardMatch[] = [];
  const add = (b: CardBill, sure: boolean, reason: string) => {
    if (!out.some((o) => o.cardId === b.cardId && o.payDate?.getTime() === b.payDate?.getTime())) out.push({ cardId: b.cardId, cardName: b.cardName, payDate: b.payDate, total: b.total, count: b.count, sure, reason });
  };
  const exact = bills.filter((b) => b.total === amt);
  // 名前・金額・引落日が合う
  exact.filter((b) => named(b) && near(b)).forEach((b, _, a) => add(b, a.length === 1, "カード会社名と金額が、取り込んだ明細の請求額と一致"));
  // 名前と金額（引落日が離れている）
  exact.filter((b) => named(b) && !near(b)).forEach((b) => add(b, false, "カード会社名と金額が一致（引落日が違います）"));
  // 金額と引落日だけ
  exact.filter((b) => !named(b) && near(b) && b.payDate).forEach((b) => add(b, false, "金額と引落日が一致（摘要にカード会社名がありません）"));
  // 名前だけ（明細の取り込み漏れや、手数料・繰越がある）
  const byName = bills.filter((b) => named(b) && near(b));
  byName.forEach((b) => add(b, false, `カード会社名が一致。取り込んだ明細の合計は ${b.total.toLocaleString()}円 で、差は ${(amt - b.total).toLocaleString()}円 です`));
  return out;
}
