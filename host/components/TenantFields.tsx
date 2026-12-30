type V = { name: string; contactName: string; email: string; phone: string; address: string; memo: string };
export function TenantFields({ v }: { v?: V }) {
  return (
    <>
      <label className="f"><span className="req">会社名</span><input name="name" defaultValue={v?.name} required /></label>
      <div className="cols">
        <label className="f">担当者<input name="contactName" defaultValue={v?.contactName} /></label>
        <label className="f">電話番号<input name="phone" defaultValue={v?.phone} /></label>
      </div>
      <label className="f">メールアドレス<input name="email" type="email" defaultValue={v?.email} /></label>
      <label className="f">住所<input name="address" defaultValue={v?.address} /></label>
      <label className="f">メモ<textarea name="memo" defaultValue={v?.memo} /></label>
    </>
  );
}
