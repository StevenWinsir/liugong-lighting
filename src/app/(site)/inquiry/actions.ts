"use server";

import {
  loginCodeSchema,
  loginRequestSchema,
  requestLoginCode,
  signInWithCode,
} from "@/modules/identity";
import { submissionSchema, submitInquiry } from "@/modules/inquiry";
import { getMailFrom } from "@/server/mail";
import { runAction, writeCookies } from "../../_data/action";
import { getCurrentActor } from "../../_data/session";
import { writePermitCookie } from "../../_data/upload-permit";

/** 提交需求。成功后把附件的上传许可写进 Cookie，由成功页使用。 */
export async function submitInquiryAction(input: unknown) {
  return runAction(submissionSchema, input, async (submission, { ip }) => {
    const result = await submitInquiry(await getCurrentActor(), submission, ip);
    if (result.state === "submitted") await writePermitCookie(result.permit);
    return result.state;
  });
}

/** 以下两项只在“提交需求须先验证邮箱”打开时使用：验证后即为登录状态，再次提交。 */
export async function requestInquiryCodeAction(input: unknown) {
  return runAction(loginRequestSchema, input, async ({ email }, { ip }) => {
    await requestLoginCode(email, ip);
    return { email, sender: getMailFrom() };
  });
}

export async function verifyInquiryEmailAction(input: unknown) {
  return runAction(loginCodeSchema, input, async (credentials, { headers }) => {
    await writeCookies(await signInWithCode(credentials, headers));
    return null;
  });
}
