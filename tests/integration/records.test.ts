import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auditLogs, statusHistory, works } from "@/db/schema";
import { recordAudit, recordStatusChange } from "@/modules/audit";
import { closeDb, getDb } from "@/server/db";
import { nextDocumentNumber } from "@/server/document-number";
import { resetDatabase } from "../support/factory";

beforeEach(resetDatabase);
afterAll(closeDb);

describe("业务编号", () => {
  it("R3-T9 100 个并发请求无重复、无报错、连续", async () => {
    const numbers = await Promise.all(
      Array.from({ length: 100 }, () => getDb().transaction((tx) => nextDocumentNumber(tx, "XD"))),
    );
    expect(new Set(numbers).size).toBe(100);
    const { rows } = await getDb().execute<{ day: string }>(
      sql`select to_char(now() at time zone 'Asia/Shanghai', 'YYYYMMDD') as day`,
    );
    const expected = Array.from(
      { length: 100 },
      (_, i) => `XD${rows[0]!.day}${String(i + 1).padStart(3, "0")}`,
    );
    expect(numbers.sort()).toEqual(expected);
  });

  it("不同前缀各自计数，事务回滚后编号退回，超过 999 变为四位", async () => {
    const next = (prefix: "XD" | "BJ") =>
      getDb().transaction((tx) => nextDocumentNumber(tx, prefix));
    expect(await next("XD")).toMatch(/001$/);
    expect(await next("BJ")).toMatch(/^BJ\d{8}001$/);
    await expect(
      getDb().transaction(async (tx) => {
        await nextDocumentNumber(tx, "XD");
        throw new Error("业务失败");
      }),
    ).rejects.toThrow("业务失败");
    expect(await next("XD")).toMatch(/002$/);
    await getDb().execute(sql`update document_counters set last_number = 999 where prefix = 'XD'`);
    expect(await next("XD")).toMatch(/^XD\d{8}1000$/);
  });
});

describe("审计与状态历史", () => {
  const entry = {
    actorId: null,
    action: "member.created",
    objectType: "user",
    objectId: randomUUID(),
  } as const;
  const change = {
    objectType: "inquiry",
    objectId: randomUUID(),
    from: null,
    to: "new",
    actorId: null,
  } as const;

  it("业务失败时，审计和状态历史一起撤销", async () => {
    await expect(
      getDb().transaction(async (tx) => {
        await recordAudit(tx, entry);
        await recordStatusChange(tx, change);
        throw new Error("业务失败");
      }),
    ).rejects.toThrow("业务失败");
    expect(await getDb().select().from(auditLogs)).toEqual([]);
    expect(await getDb().select().from(statusHistory)).toEqual([]);
  });

  it("不记录密码和验证码，手机号邮箱遮盖", async () => {
    const changes = { password: "p@ss", token: "abc", phone: "13800138000", email: "a@b.com" };
    await getDb().transaction((tx) => recordAudit(tx, { ...entry, changes }));
    const [row] = await getDb().select().from(auditLogs);
    expect(row!.changes).toEqual({
      password: "[已隐藏]",
      token: "[已隐藏]",
      phone: "138****8000",
      email: "a***@b.com",
    });
  });

  it.each(["audit_logs", "status_history"])("%s 不能修改或删除", async (table) => {
    await getDb().transaction(async (tx) => {
      await recordAudit(tx, entry);
      await recordStatusChange(tx, change);
    });
    const name = sql.identifier(table);
    await expect(getDb().execute(sql`delete from ${name}`)).rejects.toThrow();
    await expect(getDb().execute(sql`update ${name} set created_at = now()`)).rejects.toThrow();
  });
});

describe("作品类型约束", () => {
  const base = { title: "测试作品", buildingType: "office" as const, summary: "摘要" };

  it.each([{ clientName: "某某集团" }, { location: "深圳" }, { year: 2025 }])(
    "R3-T12 设计作品带有 %j 时被数据库拒绝",
    async (extra) => {
      const values = { ...base, slug: "a", type: "design_work" as const };
      await expect(getDb().insert(works).values({ ...values, ...extra })).rejects.toMatchObject({
        cause: { constraint: "works_design_work_has_no_client" },
      });
    },
  );

  it("不带这些内容的设计作品，以及带有这些内容的真实项目，可以写入", async () => {
    const real = { ...base, slug: "b", type: "real_project" as const, clientName: "某某集团" };
    await getDb().insert(works).values([{ ...base, slug: "a", type: "design_work" }, real]);
    expect(await getDb().select().from(works)).toHaveLength(2);
    await getDb().delete(works);
  });
});
