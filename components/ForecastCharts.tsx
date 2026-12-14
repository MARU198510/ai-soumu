// 予測画面のグラフ（サーバーで描くSVG。棒にマウスを乗せると金額が出る）
import { yen } from "@/lib/format";

const man = (n: number) => `${(Math.round(n / 1000) / 10).toLocaleString("ja-JP")}万`;
const W = 760, H = 280, PAD = { l: 60, r: 12, t: 30, b: 36 };

function ticks(max: number, min = 0) {
  const span = Math.max(1, max - min);
  const raw = span / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  const hi = Math.ceil(max / step) * step;
  for (let v = Math.floor(min / step) * step; v <= hi + step * 0.001; v += step) out.push(v);
  return out;
}

type SalesBar = { label: string; value: number; kind: "actual" | "current" | "forecast"; actual?: number; low?: number; high?: number };

/** 売上：実績（濃い色）と予測（薄い色・線は80%の幅） */
export function SalesChart({ bars }: { bars: SalesBar[] }) {
  const top = ticks(Math.max(1, ...bars.map((b) => Math.max(b.value, b.high ?? 0))));
  const max = top[top.length - 1];
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
  const bw = iw / bars.length;
  const y = (v: number) => PAD.t + ih - (v / max) * ih;
  const firstFc = bars.findIndex((b) => b.kind !== "actual");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="fchart" role="img" aria-label={bars.map((b) => `${b.label} ${b.kind === "actual" ? "実績" : "予測"} ${yen(b.value)}`).join("、")}>
      <defs>
        <pattern id="fc-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill="#c9d9f7" /><line x1="0" y1="0" x2="0" y2="6" stroke="#9db8ee" strokeWidth="2" />
        </pattern>
      </defs>
      {top.map((t) => (
        <g key={t}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="#e8ecf2" />
          <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" className="ax">{man(t)}</text>
        </g>
      ))}
      {firstFc > 0 && <line x1={PAD.l + firstFc * bw} x2={PAD.l + firstFc * bw} y1={4} y2={H - PAD.b} stroke="#9aa5b5" strokeDasharray="4 4" />}
      {firstFc > 0 && <text x={PAD.l + firstFc * bw + 6} y={14} className="ax">ここから予測 →</text>}
      {bars.map((b, i) => {
        const x = PAD.l + i * bw + bw * 0.18, w = bw * 0.64;
        const tip = b.kind === "actual" ? `${b.label} 実績 ${yen(b.value)}` : `${b.label} 予測 ${yen(b.value)}${b.low !== undefined ? `（80%の確率で ${yen(b.low)}〜${yen(b.high ?? 0)}）` : ""}${b.actual ? ` うち実績 ${yen(b.actual)}` : ""}`;
        return (
          <g key={i} className="hit">
            <title>{tip}</title>
            <rect x={PAD.l + i * bw} y={PAD.t} width={bw} height={ih} fill="transparent" />
            <rect x={x} y={y(b.value)} width={w} height={Math.max(2, y(0) - y(b.value))} rx="3"
              fill={b.kind === "actual" ? "var(--pri)" : "url(#fc-hatch)"} />
            {b.kind === "current" && b.actual ? <rect x={x} y={y(b.actual)} width={w} height={Math.max(2, y(0) - y(b.actual))} rx="3" fill="var(--pri)" /> : null}
            {b.low !== undefined && b.high !== undefined && (
              <g stroke="#4a5568" strokeWidth="1.5">
                <line x1={x + w / 2} x2={x + w / 2} y1={y(b.high)} y2={y(b.low)} />
                <line x1={x + w / 2 - 5} x2={x + w / 2 + 5} y1={y(b.high)} y2={y(b.high)} />
                <line x1={x + w / 2 - 5} x2={x + w / 2 + 5} y1={y(b.low)} y2={y(b.low)} />
              </g>
            )}
            <text x={PAD.l + i * bw + bw / 2} y={H - PAD.b + 18} textAnchor="middle" className={`ax ${b.kind !== "actual" ? "strong" : ""}`}>{b.label.replace("（今月）", "")}</text>
          </g>
        );
      })}
      <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke="#9aa5b5" />
    </svg>
  );
}

/** 資金：月末残高の推移と、安全の目安（1か月分の支出） */
export function CashChart({ points, safety }: { points: { label: string; value: number }[]; safety: number }) {
  const vals = points.map((p) => p.value);
  const t = ticks(Math.max(1, safety, ...vals), Math.min(0, ...vals));
  const lo = t[0], hi = t[t.length - 1];
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
  const bw = iw / points.length;
  const y = (v: number) => PAD.t + ih - ((v - lo) / (hi - lo)) * ih;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="fchart" role="img" aria-label={points.map((p) => `${p.label} ${yen(p.value)}`).join("、")}>
      {t.map((v) => (
        <g key={v}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? "#9aa5b5" : "#e8ecf2"} />
          <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" className="ax">{man(v)}</text>
        </g>
      ))}
      {points.map((p, i) => {
        const x = PAD.l + i * bw + bw * 0.2, w = bw * 0.6;
        const neg = p.value < 0, warn = !neg && p.value < safety;
        const y0 = y(0), y1 = y(p.value);
        return (
          <g key={i} className="hit">
            <title>{`${p.label} ${i === 0 ? "" : "月末"}残高 ${yen(p.value)}${neg ? "（不足）" : warn ? "（目安を下回る）" : ""}`}</title>
            <rect x={PAD.l + i * bw} y={PAD.t} width={bw} height={ih} fill="transparent" />
            <rect x={x} y={Math.min(y0, y1)} width={w} height={Math.max(2, Math.abs(y0 - y1))} rx="3"
              fill={neg ? "var(--ng)" : warn ? "#d68a1a" : i === 0 ? "#8fb0ee" : "var(--pri)"} />
            <text x={x + w / 2} y={neg ? y1 + 16 : y1 - 6} textAnchor="middle" className="val">{man(p.value)}</text>
            <text x={PAD.l + i * bw + bw / 2} y={H - PAD.b + 18} textAnchor="middle" className="ax">{p.label}</text>
          </g>
        );
      })}
      {safety > 0 && (
        <g>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(safety)} y2={y(safety)} stroke="var(--warn)" strokeWidth="2" strokeDasharray="6 4" />
          <text x={W - PAD.r} y={y(safety) - 6} textAnchor="end" className="ax warn">安全の目安（1か月分の支出）{man(safety)}</text>
        </g>
      )}
    </svg>
  );
}
