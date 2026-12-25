import { z } from "zod";

/** 注销前要原样输入登录邮箱，防止误点，也防止别人拿到没锁屏的电脑随手点掉。 */
export const closeAccountSchema = z.object({
  customerId: z.uuid(),
  confirmation: z
    .string({ error: "请输入登录邮箱" })
    .trim()
    .toLowerCase()
    .min(1, "请输入登录邮箱"),
});
export type CloseAccountInput = z.output<typeof closeAccountSchema>;
