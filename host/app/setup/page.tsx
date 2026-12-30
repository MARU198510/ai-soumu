import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { setup } from "@/app/actions/auth";
import { Msg, one, type SP } from "@/components/ui";

export const metadata = { title: "初期設定" };
export const dynamic = "force-dynamic";

export default async function Setup({ searchParams }: { searchParams: SP }) {
  if (await db.operator.count()) redirect("/login");
  const sp = await searchParams;
  return (
    <div className="auth">
      <form action={setup} className="card">
        <div className="logo"><span>AI</span>AI総務 運営管理</div>
        <h1 style={{ fontSize: 22 }}>最初の管理者を作成</h1>
        <Msg error={one(sp.error)} />
        <label className="f"><span className="req">運営会社の名前</span><input name="company" required /></label>
        <label className="f"><span className="req">管理者のお名前</span><input name="name" required /></label>
        <label className="f"><span className="req">メールアドレス</span><input name="email" type="email" autoComplete="username" required /></label>
        <label className="f"><span className="req">パスワード</span><small>10文字以上、英字と数字を含めてください</small><input name="password" type="password" autoComplete="new-password" required /></label>
        <button className="btn pri">作成してはじめる</button>
      </form>
    </div>
  );
}
