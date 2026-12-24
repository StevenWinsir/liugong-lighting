import { and, eq, exists, or, sql, type SQL } from "drizzle-orm";
import { projectMembers, projects } from "@/db/schema";
import { getDb } from "@/server/db";
import type { Actor } from "./permissions";

/**
 * 员工负责或参与的项目，对应权限范围里的 assigned。查询必须已连接 projects。
 * 项目和文件两个模块都要用，放在这里只写一份。
 */
export const participates = (actor: Actor): SQL =>
  or(
    eq(projects.managerId, actor.userId),
    exists(
      getDb()
        .select({ one: sql`1` })
        .from(projectMembers)
        .where(and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, actor.userId))),
    ),
  )!;
