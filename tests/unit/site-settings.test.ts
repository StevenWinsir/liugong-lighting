import { describe, expect, it } from "vitest";
import { resolveSiteSettings, siteSettingDefinitions } from "@/config/site-settings";

describe("站点设置", () => {
  it("每个默认值都符合自己的类型校验", () => {
    for (const entries of Object.values(siteSettingDefinitions)) {
      for (const [key, { schema, defaultValue }] of Object.entries(entries)) {
        expect(schema.safeParse(defaultValue).success, key).toBe(true);
      }
    }
  });

  it("用数据库的值覆盖默认值，不合格的忽略", () => {
    const { settings, ignored } = resolveSiteSettings([
      { group: "contact", key: "phone", value: "0755-12345678" },
      { group: "home", key: "headline", value: 42 },
      { group: "unknown", key: "x", value: 1 },
    ]);
    expect(settings.contact.phone).toBe("0755-12345678");
    expect(settings.home.headline).toBe("建筑泛光照明设计与施工图深化");
    expect(ignored).toEqual(["home.headline"]);
  });
});
