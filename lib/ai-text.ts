// 小さいAIモデルの間違いを減らすための文字の処理

/** JSONの中の大きな整数を「1,234,567」にする。小さいモデルは桁区切りを自分で付けると桁を間違えるため */
export function commaNumbers(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), (_, v) => (typeof v === "number" && Number.isInteger(v) && Math.abs(v) >= 1000 ? v.toLocaleString("en-US") : v));
  } catch { return json; }
}

/** JSONの中の1万以上の金額を「約186万円」にする（解説用。万への換算もAIにさせない） */
export function manNumbers(v: unknown): string {
  return JSON.stringify(v, (_, x) => (typeof x === "number" && Math.abs(x) >= 10000 ? `約${Math.round(x / 10000).toLocaleString("en-US")}万円` : x));
}

/** 日本語では使わない中国語（簡体字）が混ざっているか */
export const hasChinese = (s: string) => /[过请这们账单让发为时间题订应对开关还给]/.test(s);

/** 答えの中の1000以上の数字のうち、元のデータにも、データ2つの足し算・引き算にも無いもの（AIが作った疑いのある数字） */
export function unknownNumbers(answer: string, sources: string[]): string[] {
  const norm = (t: string) => t.normalize("NFKC").replace(/(\d)[,，](?=\d{3})/g, "$1");
  const known = new Set<number>();
  for (const t of sources) for (const m of norm(t).matchAll(/(\d+(?:\.\d+)?)(?:\s*(万))?/g)) known.add(Math.round(Number(m[1]) * (m[2] ? 10000 : 1)));
  const big = [...known].filter((n) => n >= 100).slice(0, 400);
  const near = (n: number, unit: number) => {
    const ok = (v: number) => Math.abs(Math.abs(v) - n) < unit;
    // 「約186万円」のような丸めた数字は、足し引きまで許すと偶然合ってしまうので、そのままの数字とだけ比べる
    return big.some(ok) || (unit === 1 && big.some((a, i) => big.slice(i + 1).some((b) => ok(a - b) || ok(a + b))));
  };
  const bad = new Set<string>();
  // 日付・番号（年や - / 英字につながる数字）は対象にしない
  for (const m of norm(answer).matchAll(/(?<![\d.\-/A-Za-z])(\d+(?:\.\d+)?)(?:\s*(万))?(?!\s*[年月万]|[\d.\-/A-Za-z%])/g)) {
    const n = Number(m[1]) * (m[2] ? 10000 : 1);
    if (n < 1000 || known.has(n)) continue;
    if (!near(n, m[2] ? (m[1].includes(".") ? 1000 : 10000) : 1)) bad.add(`${Number(m[1]).toLocaleString("en-US")}${m[2] ?? ""}`);
  }
  return [...bad];
}
