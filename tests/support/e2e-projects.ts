import { randomUUID } from "node:crypto";
import { z } from "zod";
import { acceptQuote } from "@/modules/quote";
import { createUser, signInAs, type createStudio } from "./factory";
import {
  addDeliverable,
  draftQuote,
  evaluatingInquiry,
  ip,
  moveProject,
  quoteRow,
  send,
  submitVersion,
} from "./projects";

const input = z.object({
  /** 客户的邮箱，会新建这个客户 */
  email: z.string(),
  /** 做到哪一步：已发出报价、项目已启动、有一项成果等审核 */
  stage: z.enum(["quoted", "started", "in_review"]),
  quote: z.record(z.string(), z.unknown()).optional(),
});

const signIn = async (user: Parameters<typeof createUser>[0]) => signInAs((await createUser(user)).id);

/** 所有准备好的项目共用一个管理员：选成员的下拉框最多列 100 人，每个项目都新建会把后来的挤出去 */
let admin: ReturnType<typeof signIn> | undefined;

/** 直接用业务函数把数据准备到某一步，让用例只走自己要测的那一段。 */
export async function prepareProject(body: unknown) {
  const { email, stage, quote } = input.parse(body);
  const id = randomUUID().slice(0, 8);
  const studio = {
    customerA: await signIn({ email, role: "customer", name: "" }),
    designerA: await signIn({ email: `designer-${id}@example.com`, role: "designer", name: `设计师${id}` }),
    admin: await (admin ??= signIn({ email: "prepared-admin@example.com", role: "admin", name: "准备数据的负责人", twoFactorEnabled: true })),
  } as Awaited<ReturnType<typeof createStudio>>;
  const inquiry = await evaluatingInquiry(studio);
  const quoteId = await draftQuote(studio, inquiry.id, { title: `项目${id}`, ...quote });
  await send(studio, quoteId);
  const { number } = await quoteRow(quoteId);
  const base = { inquiryId: inquiry.id, quoteId, quoteNumber: number, title: `项目${id}`, designer: `designer-${id}@example.com` };
  if (stage === "quoted") return base;
  const { version } = await quoteRow(quoteId);
  const { projectId } = await acceptQuote(studio.customerA.actor, { quoteId, version }, ip);
  await moveProject(studio, projectId, "in_progress", { reason: "首笔款已到账" });
  if (stage === "started") return { ...base, projectId };
  const deliverableId = await addDeliverable(studio.designerA.actor, projectId);
  const files = await submitVersion(studio.designerA.actor, deliverableId);
  return { ...base, projectId, deliverableId, ...files };
}
