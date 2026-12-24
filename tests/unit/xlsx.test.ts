import { describe, expect, it } from "vitest";
import { niceMax } from "@/app/admin/reports/month-chart";
import { createXlsx, guardFormula } from "@/server/xlsx";
import { unzip } from "../support/xlsx";

describe("导出 Excel（R8-06）", () => {
  it("以公式符号开头的内容前面加单引号，只当文字", () => {
    for (const text of ["=1+1", "+86", "-1", "@SUM(A1)", "\tx", "\rx"]) expect(guardFormula(text)).toBe(`'${text}`);
    expect(guardFormula("王工 =1")).toBe("王工 =1");
  });

  it("内容写成文字类型，没有任何公式；数字保持数字；特殊字符不破坏文件", async () => {
    const body = await createXlsx(
      "询单",
      [{ title: "说明" }, { title: "金额", money: true }, { title: "数量" }],
      [
        ['=HYPERLINK("http://x","点我")', 1234.5, 3],
        ["<b>&\u0000\u0008 灯\n光 \ud800", null, -1],
      ],
    );
    const files = unzip(body);
    expect(Object.keys(files)).toHaveLength(6);
    const sheet = files["xl/worksheets/sheet1.xml"]!;
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain(`'=HYPERLINK("http://x","点我")</t>`);
    expect(sheet).toContain('<c r="B2" s="2"><v>1234.5</v></c>');
    expect(sheet).toContain('<c r="C3"><v>-1</v></c>');
    expect(sheet).toContain("&lt;b&gt;&amp; 灯\n光 \ufffd");
    expect(sheet).toContain('<autoFilter ref="A1:C3"/>');
    expect(sheet).not.toMatch(/[\u0000-\u0008]/);
  });

  it("超过 26 列和没有数据时也正确", async () => {
    const columns = Array.from({ length: 28 }, (_, i) => ({ title: `列${i}` }));
    const sheet = unzip(await createXlsx("空", columns, []))["xl/worksheets/sheet1.xml"]!;
    expect(sheet).toContain('r="Z1"');
    expect(sheet).toContain('r="AB1"');
    expect(sheet).toContain('ref="A1:AB1"');
  });
});

it("看板坐标轴取整到好读的数", () => {
  expect([0, 1, 3, 12, 50, 51, 734].map(niceMax)).toEqual([1, 1, 5, 20, 50, 100, 1000]);
});
