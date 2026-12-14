import type { Customer } from "@prisma/client";
export function CustomerFields({ c }: { c?: Customer }) {
  return (
    <>
      <label className="f"><span className="req">会社名</span><input name="name" defaultValue={c?.name} required /></label>
      <div className="cols">
        <label className="f">担当者<input name="contact" defaultValue={c?.contact ?? ""} /></label>
        <label className="f">業種<input name="industry" defaultValue={c?.industry ?? ""} placeholder="例：製造" /></label>
      </div>
      <div className="cols">
        <label className="f">電話番号<input name="phone" type="tel" defaultValue={c?.phone ?? ""} /></label>
        <label className="f">メールアドレス<input name="email" type="email" defaultValue={c?.email ?? ""} /></label>
      </div>
      <label className="f">住所<input name="address" defaultValue={c?.address ?? ""} /></label>
      <label className="f">銀行の振込名義（カナ）<small>入金の消込に使います。銀行明細で消込むと自動で覚えます</small><input name="payerName" defaultValue={c?.payerName ?? ""} placeholder="例：ﾔﾏﾀﾞｼﾖｳｼﾞ" /></label>
      <label className="f">メモ<textarea name="memo" defaultValue={c?.memo ?? ""} /></label>
    </>
  );
}
