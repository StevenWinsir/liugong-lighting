import { z } from "zod";
import { customerSources, customerTypes } from "@/config/business";
import { loginLimits } from "@/config/limits";

/** 输入规则，浏览器表单和服务端共用（handoff 4.5）。 */

const email = z
  .string({ error: "请填写邮箱" })
  .trim()
  .toLowerCase()
  .min(1, "请填写邮箱")
  .max(254, "邮箱地址过长，请检查")
  .pipe(z.email("请输入正确的邮箱，例如 name@example.com"));

const digits = (label: string) =>
  z
    .string({ error: `请填写${label}` })
    .transform((value) => value.replace(/\s/g, ""))
    .pipe(
      z
        .string()
        .regex(new RegExp(`^\\d{${loginLimits.codeLength}}$`), `请输入 ${loginLimits.codeLength} 位数字${label}`),
    );

/** 选填文字：去除首尾空格，空内容存为 null。 */
const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label}最多 ${max} 个字`)
    .transform((value) => value || null);

const PHONE = /^\+?[\d ()-]{7,30}$/;
const PHONE_HINT = "请输入正确的电话，例如 13800138000 或 010-88886666";
/** 必填的联系电话，供需求表单使用。只供回访，与登录手机号无关（handoff 13.5） */
export const contactPhoneSchema = z
  .string({ error: "请填写手机号" })
  .trim()
  .min(1, "请填写手机号")
  .regex(PHONE, PHONE_HINT);

const newPassword = z
  .string({ error: "请填写密码" })
  .min(loginLimits.staffPasswordMinLength, `密码至少 ${loginLimits.staffPasswordMinLength} 位`)
  .max(128, "密码最多 128 位");

export const requestCodeSchema = z.object({ email });
/** 登录页获取验证码：首次登录会创建账号，所以要先主动勾选同意（handoff 16.2） */
export const loginRequestSchema = requestCodeSchema.extend({
  consent: z.literal("on", { error: "请先阅读并勾选同意" }),
});
export const loginCodeSchema = z.object({ email, code: digits("验证码") });
export const emailChangeSchema = loginCodeSchema;

export const staffLoginSchema = z.object({
  email,
  password: z.string({ error: "请填写密码" }).min(1, "请填写密码").max(128, "密码最多 128 位"),
});
export const passwordSchema = staffLoginSchema.pick({ password: true });
export const totpSchema = z.object({ code: digits("验证码") });
export const backupCodeSchema = z.object({
  code: z.string({ error: "请填写备用码" }).trim().min(1, "请填写备用码").max(40, "备用码格式不对，请检查"),
});

export const setPasswordSchema = z
  .object({
    token: z.string().min(1).max(200),
    password: newPassword,
    confirmation: z.string({ error: "请再输入一次密码" }),
  })
  .refine((value) => value.password === value.confirmation, {
    path: ["confirmation"],
    message: "两次输入的密码不一致",
  });

export const profileSchema = z.object({
  contactName: optionalText(50, "联系人"),
  company: optionalText(100, "单位名称"),
  contactPhone: optionalText(30, "联系电话").refine(
    (value) => value === null || PHONE.test(value),
    PHONE_HINT,
  ),
  customerType: z
    .union([z.literal(""), z.enum(Object.keys(customerTypes) as [keyof typeof customerTypes])], {
      error: "请从列表中选择客户类型",
    })
    .transform((value) => value || null),
  city: optionalText(50, "所在城市"),
});

export const staffRoles = ["designer", "admin"] as const;
export const memberSchema = z.object({
  name: z.string({ error: "请填写姓名" }).trim().min(1, "请填写姓名").max(50, "姓名最多 50 个字"),
  email,
  role: z.enum(staffRoles, { error: "请选择角色" }),
});
/** 管理员修改客户档案（R6-07）。 */
export const customerRecordSchema = profileSchema.extend({
  customerId: z.uuid(),
  /** 打开页面时档案的版本 */
  revision: z.string().min(1).max(50),
  source: z.enum(Object.keys(customerSources) as [keyof typeof customerSources], {
    error: "请选择客户来源",
  }),
  internalNote: optionalText(2000, "内部备注"),
});
export type CustomerRecordInput = z.output<typeof customerRecordSchema>;

export const memberIdSchema = z.object({ memberId: z.uuid() });

export type ProfileInput = z.output<typeof profileSchema>;
export type MemberInput = z.output<typeof memberSchema>;
