import type { Metadata } from "next";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = { title: "设置密码" };

export default function SetPasswordPage() {
  return (
    <>
      <h1 className="text-h2">设置后台登录密码</h1>
      <div className="mt-6">
        <SetPasswordForm />
      </div>
    </>
  );
}
