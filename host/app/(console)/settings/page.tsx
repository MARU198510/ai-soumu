import { requireAdmin } from "@/lib/auth";
import { getSetting } from "@/lib/setting";
import { saveSetting } from "@/app/actions/master";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "設定" };

export default async function Settings({ searchParams }: { searchParams: SP }) {
  await requireAdmin();
  const sp = await searchParams, c = await getSetting();
  return (
    <>
      <Top title="設定" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <form action={saveSetting} className="card form" style={{ maxWidth: 760 }}>
        <h2 style={{ margin: 0 }}>運営会社の情報（請求書に印字）</h2>
        <label className="f">会社名<input name="companyName" defaultValue={c.companyName} /></label>
        <label className="f">住所<input name="address" defaultValue={c.address} /></label>
        <div className="cols">
          <label className="f">電話番号<input name="phone" defaultValue={c.phone} /></label>
          <label className="f">メールアドレス<input name="email" type="email" defaultValue={c.email} /></label>
        </div>
        <div className="cols">
          <label className="f">インボイス登録番号<input name="invoiceRegNo" placeholder="T から始まる13桁" defaultValue={c.invoiceRegNo} /></label>
          <label className="f">請求書番号の頭文字<input name="billPrefix" defaultValue={c.billPrefix} /></label>
        </div>
        <label className="f">振込先<input name="bankInfo" defaultValue={c.bankInfo} /></label>
        <h2 style={{ margin: "8px 0 0" }}>お客さまのAI総務との通信</h2>
        <label className="f">このシステムのURL<small>お客さまのPCからインターネットで開ける https:// のURL。空欄なら通信せず、期限つきのライセンスキーだけで運用します</small><input name="publicUrl" placeholder="https://" defaultValue={c.publicUrl} /></label>
        <label className="f" style={{ maxWidth: 420 }}>通信できないときに使い続けられる日数<input name="graceDays" type="number" min={21} max={365} defaultValue={c.graceDays} /></label>
        <h2 style={{ margin: "8px 0 0" }}>お試し</h2>
        <div className="cols">
          <label className="f">日数<input name="trialDays" type="number" min={1} max={365} defaultValue={c.trialDays} /></label>
          <label className="f">AIの回数（月）<input name="trialAi" type="number" min={0} defaultValue={c.trialAi} /></label>
        </div>
        <div><button className="btn pri">保存する</button></div>
      </form>
    </>
  );
}
