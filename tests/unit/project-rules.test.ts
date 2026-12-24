import { describe, expect, it } from "vitest";
import { deliverableWorkflow, projectWorkflow } from "@/config/workflow";
import {
  changeRequestSchema,
  deliverableOperators,
  deliverableUploadSchema,
  isActive,
  mayChangeDeliverable,
  offlineReviewSchema,
  projectPlanSchema,
  projectTransitionSchema,
  remainingRevisions,
  transitionNeeds,
  type DeliverableStatus,
  type Operator,
  type ProjectStatus,
} from "@/modules/project/rules";

const id = "3f0f5f0e-3c58-4bd0-9d53-9f2e3ad2f3b1";
const messagesOf = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map(({ message }) => message) ?? [];

/** handoff 10.4：每种流转要写原因，还是款项说明。照文档另写一份。 */
const expectedNeeds: Record<string, ("reason" | "settlement")[]> = {
  "pending:in_progress": ["reason"],
  "pending:terminated": ["reason", "settlement"],
  "in_progress:delivered": [],
  "in_progress:paused": ["reason"],
  "in_progress:terminated": ["reason", "settlement"],
  "paused:in_progress": [],
  "paused:terminated": ["reason", "settlement"],
  "delivered:completed": ["settlement"],
  "delivered:in_progress": ["reason"],
};
const projectStatuses = Object.keys(projectWorkflow) as ProjectStatus[];

describe("项目流转规则", () => {
  const input = (from: string, to: string, extra = {}) => ({ projectId: id, version: 1, from, to, ...extra });

  it("没有给不存在的流转写要求", () => {
    const declared = projectStatuses.flatMap((from) => projectWorkflow[from].next.map((to) => `${from}:${to}`));
    expect(declared.sort()).toEqual(Object.keys(expectedNeeds).sort());
    for (const key of Object.keys(transitionNeeds)) expect(declared).toContain(key);
  });

  it.each(projectStatuses.flatMap((from) => projectStatuses.map((to) => [from, to] as const)))(
    "%s → %s 与文档一致",
    (from, to) => {
      const needs = expectedNeeds[`${from}:${to}`];
      const empty = projectTransitionSchema.safeParse(input(from, to));
      if (!needs) {
        expect(messagesOf(empty)).toEqual(["当前状态不能这样变更"]);
        return;
      }
      expect(messagesOf(empty)).toHaveLength(needs.length);
      const full = { reason: "原因", settlementNote: "已结清" };
      expect(projectTransitionSchema.safeParse(input(from, to, full)).success).toBe(true);
    },
  );

  it("完结和终止后不再变动", () => {
    expect(projectStatuses.filter(isActive)).toEqual(["pending", "in_progress", "paused", "delivered"]);
  });

  it("计划交付不能早于开始", () => {
    const plan = { projectId: id, version: 1, name: "项目", managerId: "", plannedStartOn: "2027-02-02", plannedDeliveryOn: "2027-02-01" };
    expect(messagesOf(projectPlanSchema.safeParse(plan))).toEqual(["计划交付日期不能早于开始日期"]);
    expect(projectPlanSchema.parse({ ...plan, plannedStartOn: "" })).toMatchObject({ plannedStartOn: null, managerId: null });
  });
});

/** handoff 10.5 的流转表。 */
const expectedOperators: Record<string, Operator[]> = {
  "drafting:in_review": ["staff"],
  "in_review:approved": ["admin", "customer"],
  "in_review:changes_requested": ["admin", "customer"],
  "changes_requested:in_review": ["staff"],
  "approved:changes_requested": ["admin"],
};
const deliverableStatuses = Object.keys(deliverableWorkflow) as DeliverableStatus[];

describe("成果审核规则", () => {
  it("每种流转都写明了操作人", () => {
    const declared = deliverableStatuses.flatMap((from) =>
      deliverableWorkflow[from].next.map((to) => `${from}:${to}`),
    );
    expect(Object.keys(deliverableOperators).sort()).toEqual(declared.sort());
  });

  it.each(deliverableStatuses.flatMap((from) => deliverableStatuses.map((to) => [from, to] as const)))(
    "%s → %s 的操作人与文档一致",
    (from, to) => {
      const everyone: Operator[] = ["customer", "staff", "admin"];
      const allowed = everyone.filter((operator) => mayChangeDeliverable(from, to, operator));
      expect(allowed.sort()).toEqual(expectedOperators[`${from}:${to}`] ?? []);
    },
  );

  it.each([
    [3, 0, 0, 3],
    [3, 0, 3, 0],
    [3, 2, 3, 2],
    [0, 0, 0, 0],
    [1, 0, 2, 0],
  ])("约定 %i 次、放行 %i 次、用了 %i 次，剩 %i 次", (includedRevisions, grantedRevisions, usedRevisions, left) => {
    expect(remainingRevisions({ includedRevisions, grantedRevisions, usedRevisions })).toBe(left);
  });

  it("空白意见不算，至少写一条", () => {
    const base = { deliverableId: id, versionId: id };
    expect(messagesOf(changeRequestSchema.safeParse({ ...base, comments: [" ", ""] }))).toEqual(["请至少写一条修改意见"]);
    expect(changeRequestSchema.parse({ ...base, comments: [" 顶部太亮 ", ""] }).comments).toEqual(["顶部太亮"]);
  });

  it("线下确认要写经过、附凭证，提出修改时还要写意见", () => {
    const base = { deliverableId: id, versionId: id, note: "", fileIds: [] };
    expect(messagesOf(offlineReviewSchema.safeParse({ ...base, conclusion: "approved" }))).toHaveLength(2);
    expect(messagesOf(offlineReviewSchema.safeParse({ ...base, conclusion: "changes_requested", comments: [] }))).toHaveLength(3);
    expect(messagesOf(offlineReviewSchema.safeParse(base))).toContain("请选择客户的答复");
  });

  it("预览版不收源文件，正式版可以", () => {
    const file = { deliverableId: id, name: "立面.dwg", size: 100, modifiedAt: 1 };
    expect(messagesOf(deliverableUploadSchema.safeParse({ ...file, kind: "preview" }))[0]).toContain("不支持这种格式");
    expect(deliverableUploadSchema.safeParse({ ...file, kind: "final" }).success).toBe(true);
  });
});
