import { describe, expect, it } from "vitest";
import { businessDefaults } from "@/config/business";
import {
  canTransition,
  deliverableWorkflow,
  fileWorkflow,
  inquiryWorkflow,
  projectWorkflow,
  quoteWorkflow,
} from "@/config/workflow";

const workflows = {
  inquiryWorkflow,
  quoteWorkflow,
  projectWorkflow,
  deliverableWorkflow,
  fileWorkflow,
};

describe("状态流转表", () => {
  it.each(Object.entries(workflows))("%s 的每个目标状态都已声明", (_name, workflow) => {
    const states = Object.keys(workflow);
    for (const { next } of Object.values(workflow)) {
      for (const target of next) expect(states).toContain(target);
    }
  });

  it("终态不能再流转", () => {
    expect(inquiryWorkflow.won.next).toEqual([]);
    expect(quoteWorkflow.accepted.next).toEqual([]);
    expect(projectWorkflow.completed.next).toEqual([]);
    expect(projectWorkflow.terminated.next).toEqual([]);
  });

  it("只允许表中列出的流转", () => {
    expect(canTransition(inquiryWorkflow, "quoted", "won")).toBe(true);
    expect(canTransition(inquiryWorkflow, "new", "won")).toBe(false);
    expect(canTransition(quoteWorkflow, "draft", "accepted")).toBe(false);
    // 数据库里出现表中没有的状态时，一律不允许
    expect(canTransition(inquiryWorkflow, "unknown" as "new", "won")).toBe(false);
  });

  it("默认付款节点合计 100%", () => {
    const total = businessDefaults.paymentMilestones.reduce((sum, item) => sum + item.percent, 0);
    expect(total).toBe(100);
  });
});
