import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { inquiryWorkflow } from "@/config/workflow";
import {
  attachmentUploadSchema,
  followUpSchema,
  inquiryFormSchema,
  isOpen,
  mayTransition,
  nextStatuses,
  reasonsFor,
  staffInquirySchema,
  submissionSchema,
  transitionOperators,
  transitionSchema,
  type InquiryStatus,
  type Operator,
} from "@/modules/inquiry/rules";

const statuses = Object.keys(inquiryWorkflow) as InquiryStatus[];

/** handoff 10.2 的流转表，照文档另写一份，不从代码推导。 */
const expected: Record<string, Operator[]> = {
  "new:evaluating": ["staff"],
  "new:invalid": ["staff"],
  "evaluating:awaiting_info": ["assignee", "admin"],
  "evaluating:quoted": ["system"],
  "evaluating:closed": ["assignee", "admin"],
  "awaiting_info:evaluating": ["customer", "staff"],
  "awaiting_info:closed": ["assignee", "admin"],
  "quoted:won": ["system"],
  "quoted:evaluating": ["system", "admin"],
  "quoted:closed": ["system", "admin"],
  "closed:evaluating": ["admin"],
  "invalid:evaluating": ["admin"],
};
const everyone: Operator[] = ["customer", "staff", "assignee", "admin", "system"];

describe("询单流转规则", () => {
  it("每种允许的流转都写明了操作人，没有多余的", () => {
    const declared = statuses.flatMap((from) =>
      inquiryWorkflow[from].next.map((to) => `${from}:${to}`),
    );
    expect(Object.keys(transitionOperators).sort()).toEqual(declared.sort());
  });

  it.each(statuses.flatMap((from) => statuses.map((to) => [from, to] as const)))(
    "%s → %s 的操作人与文档一致",
    (from, to) => {
      const allowed = everyone.filter((operator) => mayTransition(from, to, [operator]));
      expect(allowed.sort()).toEqual((expected[`${from}:${to}`] ?? []).sort());
      expect(mayTransition(from, to, [])).toBe(false);
    },
  );

  it("页面只显示当前操作人能做的流转", () => {
    expect(nextStatuses("evaluating", ["staff"])).toEqual([]);
    expect(nextStatuses("evaluating", ["staff", "assignee"])).toEqual(["awaiting_info", "closed"]);
    expect(nextStatuses("won", everyone)).toEqual([]);
  });

  it("结束和重新打开都要选原因", () => {
    expect(reasonsFor("evaluating", "closed")).toHaveProperty("price");
    expect(reasonsFor("new", "invalid")).toHaveProperty("spam");
    expect(reasonsFor("closed", "evaluating")).toHaveProperty("customer_returned");
    expect(reasonsFor("invalid", "evaluating")).toHaveProperty("customer_returned");
    expect(reasonsFor("new", "evaluating")).toBeNull();
    expect(statuses.filter(isOpen)).toEqual(["new", "evaluating", "awaiting_info", "quoted"]);
  });
});

const SAMPLE_ID = "5f0c2b1e-8a53-4a52-9d0f-3b1b9b1f2a10";
const messages = (schema: z.ZodType, input: unknown) => {
  const { error } = schema.safeParse(input);
  return Object.fromEntries(
    (error?.issues ?? []).map(({ path, message }) => [path.join("."), message]),
  );
};

describe("提交需求的校验", () => {
  const form = {
    buildingType: "hotel",
    city: " 杭州 ",
    services: ["concept_rendering", "concept_rendering"],
    contactName: "王工",
    email: "Wang@Example.com",
    phone: "13800138000",
    consent: true,
  };

  it("只填必填项就能通过，选填项存为空，重复的服务只留一个", () => {
    expect(inquiryFormSchema.parse(form)).toMatchObject({
      city: "杭州",
      services: ["concept_rendering"],
      email: "wang@example.com",
      projectName: null,
      height: null,
      area: null,
      budgetRange: null,
      expectedDate: null,
      description: "",
    });
  });

  it("选填项填了就保存，不在列表里或格式不对会提示", () => {
    const filled = { projectName: "湖滨酒店", height: "unknown", expectedDate: "2027-03-01" };
    expect(inquiryFormSchema.parse({ ...form, ...filled })).toMatchObject(filled);
    expect(messages(inquiryFormSchema, { ...form, height: "很高", expectedDate: "明年" })).toEqual({
      height: "请从列表中选择",
      expectedDate: "请选择正确的日期",
    });
  });

  it("六项必填和勾选同意，缺了逐项提示", () => {
    expect(messages(inquiryFormSchema, {})).toEqual({
      buildingType: "请选择建筑类型",
      city: "请填写所在城市",
      services: "请至少选择一项服务",
      contactName: "请填写联系人",
      email: expect.stringMatching(/邮箱/),
      phone: "请填写手机号",
      consent: "请先阅读并勾选同意",
    });
  });

  it("来源页面只收站内路径，不合格的忽略，不影响提交", () => {
    const submit = (sourcePage: unknown) =>
      submissionSchema.parse({
        ...form,
        submissionKey: SAMPLE_ID,
        sourcePage,
        website: "",
        elapsedMs: 9000,
      }).sourcePage;
    expect(submit("/works/a")).toBe("/works/a");
    for (const bad of ["//evil.example", "https://evil.example", "/a b", undefined, null]) {
      expect(submit(bad)).toBeNull();
    }
  });

  it("程序乱填隐藏字段和用时，按可疑处理而不是报错", () => {
    const parsed = submissionSchema.parse({
      ...form,
      submissionKey: SAMPLE_ID,
      website: 1,
      elapsedMs: "x",
    });
    expect(parsed).toMatchObject({ website: "filled", elapsedMs: 0 });
  });

  it("代客户录入可以没有邮箱，但要发回执就必须填", () => {
    const { consent, email, ...staff } = form;
    expect(consent && email).toBeTruthy();
    const input = { ...staff, submissionKey: SAMPLE_ID };
    expect(staffInquirySchema.parse(input).email).toBeNull();
    expect(messages(staffInquirySchema, { ...input, sendReceipt: true })).toEqual({
      email: "要发回执邮件，请先填写客户的邮箱",
    });
    expect(staffInquirySchema.parse({ ...input, email, sendReceipt: true }).email).toBe(
      "wang@example.com",
    );
  });
});

describe("状态变更的校验", () => {
  const change = (from: InquiryStatus, to: InquiryStatus, rest: object = {}) =>
    messages(transitionSchema, { inquiryId: SAMPLE_ID, version: 1, from, to, ...rest });

  it("开始评估要先选负责人", () => {
    expect(change("new", "evaluating")).toEqual({ assigneeId: "请选择负责人" });
    expect(change("new", "evaluating", { assigneeId: SAMPLE_ID })).toEqual({});
  });

  it("请客户补充要写明缺什么", () => {
    expect(change("evaluating", "awaiting_info")).toHaveProperty("missingInfo");
    expect(change("evaluating", "awaiting_info", { missingInfo: "立面图" })).toEqual({});
    expect(change("awaiting_info", "evaluating")).toEqual({});
  });

  it("关闭、无效、重新打开要选列表里的原因，选其他要写明", () => {
    for (const [from, to, reason] of [
      ["evaluating", "closed", "price"],
      ["new", "invalid", "spam"],
      ["closed", "evaluating", "customer_returned"],
    ] as const) {
      expect(change(from, to)).toEqual({ reason: "请选择原因" });
      expect(change(from, to, { reason: "constructor" })).toEqual({ reason: "请选择原因" });
      expect(change(from, to, { reason })).toEqual({});
      expect(change(from, to, { reason: "other" })).toEqual({ note: "选“其他”时请写明原因" });
      expect(change(from, to, { reason: "other", note: "说明" })).toEqual({});
    }
  });
});

describe("跟进和附件的校验", () => {
  it("跟进要选方式、写内容，“作品说明”由系统记录，不能手选", () => {
    expect(messages(followUpSchema, { inquiryId: SAMPLE_ID })).toEqual({
      method: "请选择跟进方式",
      content: "请填写跟进内容",
    });
    expect(
      messages(followUpSchema, { inquiryId: SAMPLE_ID, method: "statement", content: "x" }),
    ).toHaveProperty("method");
  });

  it("附件要选资料类别", () => {
    const input = { inquiryId: SAMPLE_ID, fileName: "立面.pdf", size: 10 };
    expect(messages(attachmentUploadSchema, input)).toHaveProperty("category", "请选择资料类别");
  });
});
