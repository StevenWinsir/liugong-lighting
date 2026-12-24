import { eq, sql } from "drizzle-orm";
import { offlineVouchers, projects } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { claimFiles } from "@/modules/file";
import { authorize, deny, type Actor } from "@/modules/identity";
import { advanceInquiry, type LockedInquiry } from "@/modules/inquiry";
import { createProject } from "@/modules/project";
import { today } from "@/server/dates";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { notifyQuote } from "./notices";
import type { OfflineAnswer } from "./rules";
import { changeStatus, lockQuote, type LockedQuote } from "./transitions";

type Answer = { quoteId: string; version: number };

/**
 * 接受或拒绝前重新核对：是不是最新一版、有没有过期（handoff 10.3、R7-T4）。
 * 不看页面传来的内容，只看此刻数据库里的状态。
 */
async function assertAnswerable(
  tx: Transaction,
  { quote, inquiry }: { quote: LockedQuote; inquiry: LockedInquiry },
  version: number,
): Promise<void> {
  if (quote.status === "superseded") {
    throw new AppError("conflict", "我们已经发出新的版本，这一版不能再答复。请查看最新报价。");
  }
  if (quote.status === "accepted" || quote.status === "rejected") {
    throw new AppError("conflict", "这份报价已经答复过了，请刷新页面查看最新状态。");
  }
  const { rows } = await tx.execute<{ expired: boolean }>(
    sql`select ${quote.validUntil}::date < ${today} as expired`,
  );
  if (quote.status === "expired" || rows[0]?.expired) {
    throw new AppError("conflict", `这份报价的有效期到 ${quote.validUntil}，已经过期。请联系我们重新报价。`);
  }
  if (quote.status !== "sent" || quote.version !== version) {
    throw new AppError("conflict", "报价内容有变化，请刷新页面核对后再答复。");
  }
  if (inquiry.status !== "quoted") {
    throw new AppError("conflict", "这份报价已经停止使用。需要继续时请联系我们。");
  }
}

/** 接受：报价成交、询单成交、创建项目，全部在同一事务（R7-05）。 */
async function accept(
  tx: Transaction,
  { quote, inquiry }: { quote: LockedQuote; inquiry: LockedInquiry },
  change: Parameters<typeof changeStatus>[2],
  actor: Actor,
): Promise<string> {
  await changeStatus(tx, quote, change);
  await advanceInquiry(tx, inquiry, {
    to: "won",
    reason: `${change.operator === "customer" ? "客户接受" : "线下确认"}报价 ${quote.number} 第 ${quote.versionNumber} 版`,
    actorId: actor.userId,
  });
  return createProject(tx, { quote, inquiry, actorId: actor.userId });
}

/**
 * 客户本人接受报价。管理员不能代点（R7-T6）。连续点几次、网络重试时，后到的请求排队等锁，
 * 看到已经是自己接受的，就返回同一个项目（R7-T5）。
 */
export async function acceptQuote(
  actor: Actor,
  { quoteId, version }: Answer,
  ip: string,
): Promise<{ projectId: string }> {
  if (actor.role !== "customer") deny(actor, "quote.answer");
  return getDb().transaction(async (tx) => {
    const { inquiry, quote } = await lockQuote(tx, actor, quoteId);
    authorize(actor, "quote.answer", { own: inquiry.customerId === actor.userId });
    if (quote.status === "accepted" && quote.answeredBy === actor.userId) {
      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.quoteId, quoteId));
      return { projectId: project!.id };
    }
    await assertAnswerable(tx, { quote, inquiry }, version);
    const projectId = await accept(
      tx,
      { quote, inquiry },
      {
        to: "accepted",
        operator: "customer",
        actorId: actor.userId,
        set: {
          answerChannel: "customer",
          answeredBy: actor.userId,
          answeredAt: sql`now()`,
          answerIp: ip,
        },
      },
      actor,
    );
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "quote.accepted",
      objectType: "quote",
      objectId: quoteId,
      changes: { versionNumber: quote.versionNumber, total: quote.total },
      ip,
    });
    await notifyQuote(
      tx,
      { quote, inquiry },
      {
        event: "quoteAnswered",
        key: "answered",
        summary: `客户接受了第 ${quote.versionNumber} 版，项目已自动建立。`,
        only: "staff",
      },
    );
    return { projectId };
  });
}

/** 客户拒绝报价并写明原因。询单留在已报价，由工作室决定重新报价还是关闭。 */
export async function rejectQuote(
  actor: Actor,
  { quoteId, version, reason }: Answer & { reason: string },
  ip: string,
): Promise<void> {
  if (actor.role !== "customer") deny(actor, "quote.answer");
  await getDb().transaction(async (tx) => {
    const { inquiry, quote } = await lockQuote(tx, actor, quoteId);
    authorize(actor, "quote.answer", { own: inquiry.customerId === actor.userId });
    await assertAnswerable(tx, { quote, inquiry }, version);
    await changeStatus(tx, quote, {
      to: "rejected",
      operator: "customer",
      actorId: actor.userId,
      reason,
      set: {
        answerChannel: "customer",
        answeredBy: actor.userId,
        answeredAt: sql`now()`,
        answerIp: ip,
        answerNote: reason,
      },
    });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "quote.rejected",
      objectType: "quote",
      objectId: quoteId,
      changes: { versionNumber: quote.versionNumber },
      ip,
    });
    await notifyQuote(
      tx,
      { quote, inquiry },
      {
        event: "quoteAnswered",
        key: "answered",
        summary: `客户没有接受第 ${quote.versionNumber} 版，原因请到后台查看。`,
        only: "staff",
      },
    );
  });
}

/**
 * 登记线下确认：客户用电话、微信或书面答复时，由管理员上传凭证后登记（handoff 12.2、R7-T6）。
 * 记录里的操作人是管理员，方式是“线下确认”，不会显示成客户本人操作。
 */
export async function recordOfflineAnswer(
  actor: Actor,
  { quoteId, version, answer, note, fileIds }: OfflineAnswer,
  ip: string,
): Promise<{ projectId: string | null }> {
  authorize(actor, "quote.send");
  return getDb().transaction(async (tx) => {
    const { inquiry, quote } = await lockQuote(tx, actor, quoteId);
    await assertAnswerable(tx, { quote, inquiry }, version);
    const change = {
      to: answer,
      operator: "admin",
      actorId: actor.userId,
      reason: `线下确认：${note}`,
      set: {
        answerChannel: "offline",
        answeredBy: actor.userId,
        answeredAt: sql`now()`,
        answerIp: ip,
        answerNote: note,
      },
    } as const;
    let projectId: string | null = null;
    if (answer === "accepted") projectId = await accept(tx, { quote, inquiry }, change, actor);
    else await changeStatus(tx, quote, change);
    await claimFiles(tx, actor, {
      fileIds,
      scene: "contractVoucher",
      owner: { type: "quote", id: quoteId },
    });
    await tx.insert(offlineVouchers).values(fileIds.map((fileId) => ({ quoteId, fileId })));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "quote.offline_answered",
      objectType: "quote",
      objectId: quoteId,
      changes: { answer, versionNumber: quote.versionNumber, total: quote.total, vouchers: fileIds },
      ip,
    });
    return { projectId };
  });
}
