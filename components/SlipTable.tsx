import { yen } from "@/lib/format";
export function SlipTable({ pay, ded, net }: { pay: [string, number][]; ded: [string, number][]; net: number }) {
  return (
    <div className="grid">
      <table><thead><tr><th>支給</th><th className="r">金額</th></tr></thead><tbody>{pay.filter(([, v]) => v).map(([k, v]) => <tr key={k}><td>{k}</td><td className="r">{yen(v)}</td></tr>)}<tr><td><b>総支給額</b></td><td className="r"><b>{yen(pay.reduce((a, [, v]) => a + v, 0))}</b></td></tr></tbody></table>
      <table><thead><tr><th>控除</th><th className="r">金額</th></tr></thead><tbody>{ded.filter(([, v]) => v).map(([k, v]) => <tr key={k}><td>{k}</td><td className="r">{yen(v)}</td></tr>)}<tr><td><b>控除合計</b></td><td className="r"><b>{yen(ded.reduce((a, [, v]) => a + v, 0))}</b></td></tr></tbody></table>
      <div style={{ gridColumn: "1 / -1", textAlign: "right", fontSize: 22 }}>差引支給額 <b>{yen(net)}</b></div>
    </div>
  );
}
