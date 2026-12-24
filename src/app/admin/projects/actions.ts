"use server";

import { refresh } from "next/cache";
import type { z } from "zod";
import type { Actor } from "@/modules/identity";
import {
  commentResolutionSchema,
  createDeliverable,
  deleteDeliverable,
  deliverableCreationSchema,
  deliverableFileSchema,
  deliverableIdSchema,
  deliverableUpdateSchema,
  grantRevisions,
  milestoneRemovalSchema,
  milestoneSchema,
  offlineReviewSchema,
  postMessage,
  projectMemberRemovalSchema,
  projectMemberSchema,
  projectPlanSchema,
  projectTransitionSchema,
  recordOfflineReview,
  removeDeliverableFile,
  removeMilestone,
  removeProjectMember,
  reopenDeliverable,
  reopenSchema,
  resolveComment,
  revisionGrantSchema,
  saveMilestone,
  saveProjectPlan,
  setProjectMember,
  staffMessageSchema,
  submissionSchema,
  submitDeliverable,
  transitionProject,
  updateDeliverable,
} from "@/modules/project";
import { runAction } from "../../_data/action";
import { requireStaff } from "../../_data/session";

// 权限由业务函数检查，见 src/modules/project。

/** 执行一次操作，然后刷新当前页面。 */
const perform = <S extends z.ZodType>(
  schema: S,
  input: unknown,
  run: (actor: Actor, input: z.output<S>, ip: string) => Promise<unknown>,
) =>
  runAction(schema, input, async (parsed, { ip }) => {
    await run(await requireStaff(), parsed, ip);
    refresh();
    return null;
  });

export async function transitionProjectAction(input: unknown) {
  return perform(projectTransitionSchema, input, transitionProject);
}
export async function saveProjectPlanAction(input: unknown) {
  return perform(projectPlanSchema, input, saveProjectPlan);
}
export async function setMemberAction(input: unknown) {
  return perform(projectMemberSchema, input, setProjectMember);
}
export async function removeMemberAction(input: unknown) {
  return perform(projectMemberRemovalSchema, input, removeProjectMember);
}
export async function saveMilestoneAction(input: unknown) {
  return perform(milestoneSchema, input, saveMilestone);
}
export async function removeMilestoneAction(input: unknown) {
  return perform(milestoneRemovalSchema, input, removeMilestone);
}

export async function createDeliverableAction(input: unknown) {
  return perform(deliverableCreationSchema, input, createDeliverable);
}
export async function updateDeliverableAction(input: unknown) {
  return perform(deliverableUpdateSchema, input, updateDeliverable);
}
/** 删除后当前页面已经不存在，由页面跳回项目，不在这里刷新。 */
export async function deleteDeliverableAction(input: unknown) {
  return runAction(deliverableIdSchema, input, async (deliverable, { ip }) =>
    deleteDeliverable(await requireStaff(), deliverable, ip),
  );
}
export async function removeDeliverableFileAction(input: unknown) {
  return perform(deliverableFileSchema, input, removeDeliverableFile);
}
export async function submitDeliverableAction(input: unknown) {
  return perform(submissionSchema, input, submitDeliverable);
}
export async function resolveCommentAction(input: unknown) {
  return perform(commentResolutionSchema, input, resolveComment);
}
export async function grantRevisionsAction(input: unknown) {
  return perform(revisionGrantSchema, input, grantRevisions);
}
export async function reopenDeliverableAction(input: unknown) {
  return perform(reopenSchema, input, reopenDeliverable);
}
export async function offlineReviewAction(input: unknown) {
  return perform(offlineReviewSchema, input, recordOfflineReview);
}

export async function postStaffMessageAction(input: unknown) {
  return perform(staffMessageSchema, input, (actor, { visibility, ...message }) =>
    postMessage(actor, { ...message, isInternal: visibility === "internal" }),
  );
}
