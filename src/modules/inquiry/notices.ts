import { buildingTypes, serviceTypes } from "@/config/business";
import type { NotificationEvent } from "@/config/notifications";
import { adminInquiryHref } from "@/config/routes";
import { isActiveStaff } from "@/modules/identity";
import { notify } from "@/modules/notification";
import type { Transaction } from "@/server/db";
import type { ServiceType } from "./rules";

/** 通知里的一句摘要：不含联系方式和项目名称（handoff 15.3）。 */
export const summarize = (input: {
  city: string;
  buildingType: keyof typeof buildingTypes;
  services: readonly ServiceType[];
}) =>
  `${input.city}，${buildingTypes[input.buildingType]}，${input.services.map((service) => serviceTypes[service]).join("、")}`;

/** 站内提醒负责人。没有负责人或其账号已停用时，提醒全部管理员。 */
export async function notifyAssignee(
  tx: Transaction,
  inquiry: { id: string; number: string; assigneeId: string | null },
  { event, key, summary }: { event: NotificationEvent; key: string; summary: string },
): Promise<void> {
  const { assigneeId } = inquiry;
  await notify(tx, {
    event,
    eventKey: `inquiry:${inquiry.id}:${key}`,
    params: { number: inquiry.number, summary },
    href: { staff: adminInquiryHref(inquiry.id) },
    ...(assigneeId && (await isActiveStaff(tx, assigneeId)) && { staffIds: [assigneeId] }),
  });
}
