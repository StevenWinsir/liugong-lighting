import { customerTypes } from "@/config/business";
import { recordAudit } from "@/modules/audit";
import { getMyInvoiceProfile } from "@/modules/finance";
import { getCustomerProfile, type Actor } from "@/modules/identity";
import { inquiriesOfCustomer } from "@/modules/inquiry";
import { messagesOfCustomer } from "@/modules/project";
import { businessDay, formatBusinessTime } from "@/server/dates";
import { getDb } from "@/server/db";
import { createXlsx, type Cell } from "@/server/xlsx";

/** 客户下载自己的个人信息副本（R8-07）。只含客户本人提供的内容，不含工作室的内部记录。 */
export async function exportPersonalData(
  actor: Actor,
  ip: string,
): Promise<{ name: string; body: Buffer<ArrayBuffer> }> {
  const { userId, email } = actor;
  const [profile, invoice] = await Promise.all([getCustomerProfile(actor, userId), getMyInvoiceProfile(actor)]);
  const [inquiries, messages] = await Promise.all([inquiriesOfCustomer(userId), messagesOfCustomer(userId)]);
  const rows: Cell[][] = [
    ["账号", "登录邮箱", email],
    ["联系资料", "联系人", profile.contactName],
    ["联系资料", "单位名称", profile.company],
    ["联系资料", "联系电话", profile.contactPhone],
    ["联系资料", "客户类型", profile.customerType && customerTypes[profile.customerType]],
    ["联系资料", "所在城市", profile.city],
    ["开票信息", "发票抬头", invoice?.title ?? null],
    ["开票信息", "税号", invoice?.taxNumber ?? null],
    ["开票信息", "收票邮箱", invoice?.email ?? null],
    ["开票信息", "收票电话", invoice?.phone ?? null],
    ["开票信息", "收件地址", invoice?.address ?? null],
    ...inquiries.flatMap((inquiry): Cell[][] => {
      const group = `需求 ${inquiry.number}`;
      return [
        [group, "提交时间", formatBusinessTime(inquiry.createdAt)],
        [group, "联系人", inquiry.contactName],
        [group, "电话", inquiry.phone],
        [group, "邮箱", inquiry.email],
        [group, "项目名称", inquiry.projectName],
        [group, "所在城市", inquiry.city],
        [group, "需求说明", inquiry.description],
      ];
    }),
    ...messages.map(({ project, content, createdAt }): Cell[] => [
      `项目 ${project}`,
      `${formatBusinessTime(createdAt)} 的留言`,
      content,
    ]),
  ];
  const body = await createXlsx(
    "个人信息",
    [
      { title: "类别", width: 24 },
      { title: "项目", width: 26 },
      { title: "内容", width: 70 },
    ],
    rows.filter(([, , value]) => value !== null && value !== ""),
  );
  await getDb().transaction((tx) =>
    recordAudit(tx, {
      actorId: userId,
      action: "customer.data_exported",
      objectType: "user",
      objectId: userId,
      ip,
    }),
  );
  return { name: `个人信息-${businessDay().replaceAll("-", "")}.xlsx`, body };
}
