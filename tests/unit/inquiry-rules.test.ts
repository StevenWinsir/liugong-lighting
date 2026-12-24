import { describe, expect, it } from "vitest";
import { inquiryWorkflow } from "@/config/workflow";
import {
  isOpen,
  mayTransition,
  nextStatuses,
  reasonsFor,
  transitionOperators,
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
    const declared = statuses.flatMap((from) => inquiryWorkflow[from].next.map((to) => `${from}:${to}`));
    expect(Object.keys(transitionOperators).sort()).toEqual(declared.sort());
  });

  it.each(statuses.flatMap((from) => statuses.map((to) => [from, to] as const)))("%s → %s 的操作人与文档一致", (from, to) => {
    const allowed = everyone.filter((operator) => mayTransition(from, to, [operator]));
    expect(allowed.sort()).toEqual((expected[`${from}:${to}`] ?? []).sort());
    expect(mayTransition(from, to, [])).toBe(false);
  });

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
