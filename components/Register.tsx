"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { posTotals, saleRate } from "@/lib/tax";
import { posPayStart, type PosPay } from "@/app/actions/payments";
import { PosQrPay } from "@/components/PosQrPay";
import { checkout, type SaleResult } from "@/app/actions/pos";

type P = { id: string; code: string; name: string; price: number; priceIn: number; taxRate: number; stock: Record<string, number> };
type W = { id: string; name: string };
const IN = "#in";
const yen = (n: number) => "¥" + n.toLocaleString("ja-JP");

export function Register({ products, warehouses, online }: { products: P[]; warehouses: W[]; online: boolean }) {
  const router = useRouter();
  const [wh, setWh] = useState(warehouses[0]?.id ?? "");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("soumu-pos-warehouse");
      if (saved && warehouses.some((w) => w.id === saved)) setWh(saved);
    } catch {}
  }, [warehouses]);
  const pickWh = (id: string) => { setWh(id); setCart({}); try { localStorage.setItem("soumu-pos-warehouse", id); } catch {} };
  const [q, setQ] = useState("");
  // 同じ商品でも店内と持ち帰りは別の行にする。店内飲食の行のキーは「商品ID + IN」
  const [cart, setCart] = useState<Record<string, number>>({});
  const [eatIn, setEatIn] = useState(false);
  const [method, setMethod] = useState<"現金" | "カード" | "QR" | "スマホ">("現金");
  const [phone, setPhone] = useState<Extract<PosPay, { ok: true }> | null>(null);
  const [received, setReceived] = useState("");
  const [result, setResult] = useState<SaleResult | null>(null);
  const [pending, start] = useTransition();

  const list = useMemo(() => products.filter((p) => !q || (p.name + p.code).toLowerCase().includes(q.toLowerCase())), [products, q]);
  const lines = Object.entries(cart).filter(([, n]) => n > 0).map(([key, n]) => {
    const inside = key.endsWith(IN);
    const p = products.find((x) => x.id === (inside ? key.slice(0, -IN.length) : key))!;
    return { key, p, n, inside, price: inside ? p.priceIn : p.price, rate: saleRate(p.taxRate, inside) };
  });
  const hasReduced = products.some((p) => p.taxRate === 8);
  const { total, byRate } = posTotals(lines.map((l) => ({ qty: l.n, unitPrice: l.price, taxRate: l.rate })));
  const rec = method === "現金" ? Number(received || 0) : total;
  const left = (id: string) => (products.find((x) => x.id === id)?.stock[wh] ?? 0) - (cart[id] ?? 0) - (cart[id + IN] ?? 0);
  const add = (key: string, d: number) => setCart((c) => {
    const id = key.endsWith(IN) ? key.slice(0, -IN.length) : key;
    const other = c[key === id ? id + IN : id] ?? 0;
    return { ...c, [key]: Math.max(0, Math.min((c[key] ?? 0) + d, (products.find((x) => x.id === id)?.stock[wh] ?? 0) - other)) };
  });
  const keyFor = (p: P) => (eatIn && p.taxRate === 8 ? p.id + IN : p.id);
  /** 1行だけ、店内と持ち帰りを入れ替える */
  const flip = (id: string, toIn: boolean) => setCart((c) => ({ ...c, [id + IN]: toIn ? (c[id + IN] ?? 0) + (c[id] ?? 0) : 0, [id]: toIn ? 0 : (c[id] ?? 0) + (c[id + IN] ?? 0) }));
  /** 会計全体を切り替える（軽減税率の商品だけ） */
  const switchAll = (toIn: boolean) => { setEatIn(toIn); for (const p of products) if (p.taxRate === 8) flip(p.id, toIn); };
  const reset = () => { setCart({}); setReceived(""); setMethod("現金"); setEatIn(false); setResult(null); };

  function pay() {
    start(async () => {
      const items = lines.map((l) => ({ productId: l.p.id, qty: l.n, eatIn: l.inside }));
      if (method === "スマホ") {
        setResult(null);
        const p = await posPayStart({ warehouseId: wh, cart: items });
        if (p.ok) setPhone(p); else setResult(p);
        return;
      }
      const r = await checkout({ warehouseId: wh, cart: items, method, received: rec });
      setResult(r);
      if (r.ok) router.refresh();
    });
  }

  if (phone)
    return <PosQrPay start={phone} onCancel={(m) => { setPhone(null); if (m) setResult({ ok: false, error: m }); router.refresh(); }} onPaid={(p) => { setPhone(null); setResult({ ok: true, id: p.saleId!, number: p.number!, total: p.amount, change: 0 }); router.refresh(); }} />;

  if (result?.ok)
    return (
      <div className="card done" style={{ maxWidth: 480, margin: "24px auto" }}>
        <h1>お会計が終わりました</h1>
        <p className="mut" style={{ margin: 0 }}>レシート番号 {result.number}</p>
        <div className="total" style={{ justifyContent: "center", gap: 12 }}>合計 <b>{yen(result.total)}</b></div>
        {result.change > 0 && <div className="total" style={{ justifyContent: "center", gap: 12 }}>おつり <b style={{ color: "var(--ok)" }}>{yen(result.change)}</b></div>}
        <div className="actions" style={{ justifyContent: "center" }}>
          <button className="btn pri" onClick={reset} autoFocus>次のお客さま</button>
          <Link className="btn" href={`/pos/receipt/${result.id}`}>レシートを表示</Link>
        </div>
      </div>
    );

  return (
    <div className="pos">
      <section>
        <div className="inline" style={{ marginBottom: 12 }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="商品名・コードで探す" aria-label="商品を探す" />
          {warehouses.length > 1 && (
            <select value={wh} onChange={(e) => pickWh(e.target.value)} aria-label="店舗" style={{ flex: "0 1 200px" }}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          )}
        </div>
        <div className="tiles">
          {list.map((p) => (
            <button key={p.id} className="tile" onClick={() => add(keyFor(p), 1)} disabled={left(p.id) <= 0}>
              <span>{p.name}</span><b>{yen(eatIn ? p.priceIn : p.price)}</b><small>{p.taxRate === 8 && (eatIn ? "店内10%・" : "軽減8%・")}{left(p.id) > 0 ? `残り ${left(p.id)}` : "在庫なし"}</small>
            </button>
          ))}
        </div>
        {!list.length && <p className="mut">見つかりませんでした。</p>}
      </section>
      <aside className="card cart" aria-label="お会計">
        <h2 style={{ margin: 0 }}>お会計</h2>
        {hasReduced && (
          <div className="seg two" role="group" aria-label="持ち帰りか店内飲食か">
            <button className={eatIn ? "" : "on"} onClick={() => switchAll(false)} aria-pressed={!eatIn}>持ち帰り 8%</button>
            <button className={eatIn ? "on" : ""} onClick={() => switchAll(true)} aria-pressed={eatIn}>店内飲食 10%</button>
          </div>
        )}
        {lines.length ? lines.map(({ key, p, n, inside, price, rate }) => (
          <div key={key} className="cart-line">
            <div><b>{p.name}{rate === 8 && " ※"}</b><div className="small mut">{yen(price)} × {n}</div>
              {p.taxRate === 8 && <button className="btn sm" style={{ marginTop: 4 }} onClick={() => flip(p.id, !inside)} aria-label={`${p.name}を${inside ? "持ち帰り" : "店内飲食"}に変える`}>{inside ? "店内 10%" : "持ち帰り 8%"} ⇄</button>}
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="qty"><button onClick={() => add(key, -1)} aria-label={`${p.name}を1つ減らす`}>−</button><b style={{ minWidth: 24, textAlign: "center" }}>{n}</b><button onClick={() => add(key, 1)} aria-label={`${p.name}を1つ増やす`} disabled={left(p.id) <= 0}>＋</button></div>
              <div><b>{yen(price * n)}</b></div>
            </div>
          </div>
        )) : <p className="mut" style={{ margin: 0 }}>左の商品をタップしてください。</p>}
        <div className="total">合計（税込）<b>{yen(total)}</b></div>
        <div className="small mut" style={{ textAlign: "right", marginTop: -10 }}>{byRate.length ? byRate.map((r) => <div key={r.rate}>うち消費税（{r.rate}%{r.rate === 8 && "※軽減"}）{yen(r.tax)}</div>) : "うち消費税 ¥0"}</div>
        <div className={online ? "seg two" : "seg"} role="group" aria-label="支払い方法">
          {(["現金", "カード", "QR", ...(online ? (["スマホ"] as const) : [])] as const).map((m) => <button key={m} className={method === m ? "on" : ""} onClick={() => setMethod(m)} aria-pressed={method === m}>{m === "QR" ? "QR決済" : m === "スマホ" ? "スマホ決済" : m}</button>)}
        </div>
        {method === "スマホ" && <p className="small mut" style={{ margin: 0 }}>お客さまが自分のスマホでQRコードを読み取り、カードなどで支払います。入金の確認も自動です。</p>}
        {method === "現金" && (
          <>
            <label className="f">お預かり<input value={received} onChange={(e) => setReceived(e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" placeholder="0" /></label>
            <div className="payk">
              {[1000, 5000, 10000].map((v) => <button key={v} onClick={() => setReceived(String(Number(received || 0) + v))}>+{v.toLocaleString()}</button>)}
              <button onClick={() => setReceived(String(total))}>ちょうど</button>
            </div>
            <div className="total">おつり<b style={{ fontSize: 26, color: rec >= total && total ? "var(--ok)" : "var(--mut)" }}>{rec >= total && total ? yen(rec - total) : "-"}</b></div>
          </>
        )}
        {result && !result.ok && <div className="alert ng" role="alert" style={{ margin: 0 }}>{result.error}</div>}
        <button className="btn pri" style={{ minHeight: 60, fontSize: 20 }} disabled={!lines.length || pending || (method === "現金" && rec < total)} onClick={pay}>
          {pending ? "処理中…" : method === "スマホ" ? "QRコードを出す" : "会計する"}
        </button>
        {lines.length > 0 && <button className="btn" onClick={reset}>取り消してやり直す</button>}
      </aside>
    </div>
  );
}
