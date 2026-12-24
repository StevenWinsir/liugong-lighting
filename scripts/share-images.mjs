/**
 * 生成各页的分享图（1200×630），改了页面标题后重新运行：node scripts/share-images.mjs
 * 只在开发电脑上用，需要 Playwright 的浏览器；传 --channel=chrome 可改用系统的 Chrome。
 */
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const pages = {
  services: ["承办业务", "效果图、三维建模、施工图、照度计算与现场调试"],
  works: ["作品", "夜景效果图、灯具布置图、节点大样与照度计算"],
  process: ["合作流程与常见问题", "五个步骤，每一步都写明您需要做什么"],
  inquiry: ["提交需求", "分三步填写，大约 3 分钟"],
  about: ["关于工作室", "建筑泛光照明的设计和图纸"],
  privacy: ["隐私政策", "收集哪些信息、用来做什么、保存多久"],
  terms: ["用户协议", "使用本网站的约定"],
};

const svg = async (name) =>
  `data:image/svg+xml;base64,${(await readFile(`public/brand/${name}.svg`)).toString("base64")}`;
const [logo, mark] = await Promise.all([svg("logo-horizontal-reversed"), svg("logo-mark-reversed")]);
const styles = `
  body { margin: 0; width: 1200px; height: 630px; position: relative; overflow: hidden;
    background: #0e1320; color: #fff; font-family: "PingFang SC", "Noto Sans CJK SC", sans-serif; }
  .logo { position: absolute; left: 80px; top: 68px; height: 78px; }
  .mark { position: absolute; right: 100px; top: 178px; height: 292px; }
  h1 { position: absolute; left: 80px; top: 280px; margin: 0; width: 680px; font-size: 68px;
    line-height: 1.35; font-weight: 600; word-break: keep-all; }
  p { position: absolute; left: 80px; top: 510px; margin: 0; font-size: 30px; color: #c3c9d4; }`;

const channel = process.argv.find((arg) => arg.startsWith("--channel="))?.split("=")[1];
const browser = await chromium.launch({ channel });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [segment, [title, summary]] of Object.entries(pages)) {
  await page.setContent(
    `<style>${styles}</style><img class="logo" src="${logo}"><img class="mark" src="${mark}"><h1>${title}</h1><p>${summary}</p>`,
  );
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
  const target = `src/app/(site)/${segment}/opengraph-image`;
  await page.screenshot({ path: `${target}.png` });
  await writeFile(`${target}.alt.txt`, `刘工照明工作室：${title}\n`);
}
await browser.close();
