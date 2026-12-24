import { z } from "zod";

/** 看板和导出的网址参数与统计口径（R8-05、R8-06）。口径会原样显示在页面上，改算法时一起改。 */

export const monthSchema = z
  .string()
  .regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
  .optional()
  .catch(undefined);

export const definitions = [
  ["询单数", "当月提交的询单，含工作室代客户录入的。"],
  ["有效询单", "当月提交的询单里，没有标为“无效”的。"],
  ["已成交", "当月提交的询单里，到现在已经成交的。成交发生在以后的月份，也算在提交的那个月。"],
  ["转化率", "已成交除以有效询单。最近几个月的询单还在洽谈，转化率会继续上升。"],
  ["发出报价", "最新一版在当月发出的报价合计，含税。同一询单重新报价时，只算最新发出的一版。"],
  ["成交金额", "客户在当月接受的报价合计，含税。"],
  ["实收", "到账日期在当月的收款合计，已扣除冲销。"],
  ["在建项目", "现在待启动、进行中和已暂停的项目，不随所选月份变化。"],
  ["应收与逾期", "现在已登记合同的项目里还没收到的款项；应收日期早于今天的算逾期。已终止的项目不计入。"],
] as const;

export const exportKinds = {
  inquiries: "询单",
  projects: "项目",
  payments: "收款",
} as const;
export type ExportKind = keyof typeof exportKinds;

const optionalDate = z
  .union([z.literal(""), z.iso.date("请选择正确的日期")], { error: "请选择正确的日期" })
  .default("")
  .transform((value) => value || null);

export const exportSchema = z
  .object({ kind: z.enum(["inquiries", "projects", "payments"]), from: optionalDate, to: optionalDate })
  .refine(({ from, to }) => !from || !to || from <= to, { error: "结束日期不能早于开始日期。" });
export type ExportQuery = z.output<typeof exportSchema>;
