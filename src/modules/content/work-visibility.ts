import { and, desc, eq, exists, gte, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { workScoreItems, workScoreRange } from "@/config/business";
import { site } from "@/config/site";
import { files, workAssets, workAuthorizations, works, workScores } from "@/db/schema";
import { publicImageFile } from "@/modules/file";
import { getDb } from "@/server/db";

/** 授权按上海时间的日期计算，结束日当天仍有效。 */
const today = sql`(now() at time zone ${sql.raw(`'${site.timeZone}'`)})::date`;

/** 今天在有效期内的展示授权。 */
export const hasValidAuthorization = (): SQL =>
  exists(
    getDb()
      .select({ one: sql`1` })
      .from(workAuthorizations)
      .where(
        and(
          eq(workAuthorizations.workId, works.id),
          lte(workAuthorizations.validFrom, today),
          or(isNull(workAuthorizations.validUntil), gte(workAuthorizations.validUntil, today)),
        ),
      ),
  );

const lowestScore = sql.join(
  (Object.keys(workScoreItems) as (keyof typeof workScoreItems)[]).map((key) => sql`${workScores[key]}`),
  sql`, `,
);
/** 最近一次评分的最低一项；没有评过时为空。 */
const latestLowestScore = () =>
  getDb()
    .select({ value: sql<number>`least(${lowestScore})` })
    .from(workScores)
    .where(eq(workScores.workId, works.id))
    .orderBy(desc(workScores.createdAt))
    .limit(1);

/**
 * 能不能公开（handoff 9.1、9.10）。除了“已发布”，每次查询都重新核对授权有效期和评分，
 * 所以授权到期或补录了不合格的评分后会自动停止公开，不依赖有人去点下架。
 */
export const isPublicWork = (): SQL =>
  and(
    eq(works.isPublished, true),
    isNull(works.deletedAt),
    or(eq(works.type, "design_work"), hasValidAuthorization()),
    gte(sql`(${latestLowestScore()})`, workScoreRange.passing),
  )!;

/** 能公开的素材：审核过，文件可用。查询里要连接 files。 */
export const isPublicAsset = (): SQL => and(isNotNull(workAssets.reviewedAt), publicImageFile())!;

/** 素材与文件的连接条件。 */
export const assetFile = eq(workAssets.fileId, files.id);
