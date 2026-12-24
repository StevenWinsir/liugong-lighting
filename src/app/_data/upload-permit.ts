import "server-only";
import { cookies } from "next/headers";
import { getEnv } from "@/config/env";
import { inquiryLimits } from "@/config/limits";

/** 询单附件的上传许可放在 httpOnly Cookie 里，网页脚本读不到（handoff R6-03）。 */
const PERMIT_COOKIE = "liugong.inquiry_upload";

export const readPermitCookie = async (): Promise<string | undefined> =>
  (await cookies()).get(PERMIT_COOKIE)?.value;

/** 只能在服务端操作里调用。真正的有效期由 inquiry 模块按提交时间核对。 */
export async function writePermitCookie(permit: string): Promise<void> {
  (await cookies()).set(PERMIT_COOKIE, permit, {
    httpOnly: true,
    sameSite: "lax",
    secure: getEnv().APP_BASE_URL.startsWith("https://"),
    path: "/",
    maxAge: inquiryLimits.uploadPermitHours * 3_600,
  });
}
