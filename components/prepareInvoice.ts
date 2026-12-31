// 無料AI（Ollama）はPDFを読めず、大きな写真は時間がかかる。ブラウザの中でJPEGに直してから送る
const MAX_PAGES = 3;
const LONG_SIDE = 1600;

export type Prepared = { images: Blob[]; text: string; skipped: number };

const jpeg = (c: HTMLCanvasElement) => new Promise<Blob>((ok, ng) => c.toBlob((b) => (b ? ok(b) : ng(new Error("jpeg"))), "image/jpeg", 0.9));
function whiteCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.round(w); c.height = Math.round(h);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  return { c, g };
}

export async function prepareForLocalAi(file: File): Promise<Prepared> {
  if (file.type !== "application/pdf") {
    const bmp = await createImageBitmap(file); // 写真の向き（EXIF）も直る
    const k = Math.min(1, LONG_SIDE / Math.max(bmp.width, bmp.height));
    const { c, g } = whiteCanvas(bmp.width * k, bmp.height * k);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return { images: [await jpeg(c)], text: "", skipped: 0 };
  }
  // PDFを開く部品（pdf.js）は、必要なときだけ自分のサーバー（/pdfjs/…）から読み込む
  const src = "/pdfjs/legacy/build/pdf.min.mjs";
  const pdfjs = (await import(/* webpackIgnore: true */ src)) as typeof import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/legacy/build/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({
    data: await file.arrayBuffer(), cMapUrl: "/pdfjs/cmaps/", cMapPacked: true, standardFontDataUrl: "/pdfjs/standard_fonts/", wasmUrl: "/pdfjs/wasm/",
  });
  try {
    const doc = await task.promise;
    const n = Math.min(doc.numPages, MAX_PAGES);
    const images: Blob[] = [], texts: string[] = [];
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const one = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: LONG_SIDE / Math.max(one.width, one.height) });
      const { c } = whiteCanvas(viewport.width, viewport.height);
      await page.render({ canvas: c, viewport }).promise;
      images.push(await jpeg(c));
      texts.push(toLines((await page.getTextContent()).items as Item[]));
    }
    const text = texts.join("\n").trim();
    // ソフトで作ったPDFには文字がそのまま入っている。画像より速く正確なので、請求書らしい文字があれば文字を使う
    const useful = text.length > 80 && /合計|請求|領収|金額/.test(text) && /\d{3}/.test(text);
    return { images, text: useful ? text : "", skipped: doc.numPages - n };
  } finally { await task.destroy(); }
}

type Item = { str?: string; transform?: number[]; width?: number; height?: number };
/** 同じ高さにある文字を1行にまとめる（表の行がくずれないように） */
function toLines(items: Item[]) {
  const rows: { y: number; cells: { x: number; end: number; s: string }[] }[] = [];
  for (const it of items) {
    if (!it.str?.trim() || !it.transform) continue;
    const x = it.transform[4], y = it.transform[5], h = it.height || 10;
    let row = rows.find((r) => Math.abs(r.y - y) < h * 0.5);
    if (!row) rows.push((row = { y, cells: [] }));
    row.cells.push({ x, end: x + (it.width ?? 0), s: it.str });
  }
  return rows.sort((a, b) => b.y - a.y).map((r) => {
    let out = "", end = -Infinity;
    for (const c of r.cells.sort((a, b) => a.x - b.x)) { out += (out && c.x - end > 6 ? " ｜ " : "") + c.s; end = c.end; }
    return out;
  }).join("\n");
}
