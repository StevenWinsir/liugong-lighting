import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { siteSettings } from "@/db/schema";
import { seedBaseData, seedDemoData } from "@/db/seed";
import { getSiteSettings } from "@/modules/content";
import { closeDb, getDb } from "@/server/db";

beforeEach(async () => {
  await getDb().delete(siteSettings);
});
afterAll(closeDb);

describe("站点设置读取", () => {
  it("空表时返回默认值", async () => {
    expect((await getSiteSettings()).home.headline).toBe("建筑泛光照明设计与施工图深化");
  });

  it("种子数据可重复执行，且不覆盖已有内容", async () => {
    await getDb()
      .insert(siteSettings)
      .values({ group: "contact", key: "phone", value: "0755-12345678" });
    expect(await seedBaseData(getDb())).toBeGreaterThan(0);
    expect(await seedBaseData(getDb())).toBe(0);
    expect((await getSiteSettings()).contact.phone).toBe("0755-12345678");
  });

  it("演示数据可重复执行，生产环境拒绝写入", async () => {
    await seedDemoData(getDb(), "development");
    await seedDemoData(getDb(), "staging");
    expect((await getSiteSettings()).contact.phone).toBe("400-000-0000");
    await getDb().delete(siteSettings);
    await expect(seedDemoData(getDb(), "production")).rejects.toThrow("拒绝写入演示数据");
    expect(await getDb().select().from(siteSettings)).toEqual([]);
  });

  it("分组加键唯一由数据库保证", async () => {
    const row = { group: "contact", key: "phone", value: "1" };
    await getDb().insert(siteSettings).values(row);
    await expect(getDb().insert(siteSettings).values(row)).rejects.toMatchObject({
      cause: { code: "23505" },
    });
  });
});
