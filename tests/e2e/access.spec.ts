import { globSync, readFileSync } from "node:fs";
import type { APIResponse, Browser, Page } from "@playwright/test";
import {
  adminLogin,
  createUser,
  customerLogin,
  expect,
  newEmail,
  prepareProject,
  randomIp,
  staffPassword,
  test,
} from "../support/e2e";

/**
 * 四种角色逐一打开全部受限页面、重放全部操作（R8-T7，handoff 12.2）。
 * 页面和操作从代码里自动收集：新增页面不写预期、新增操作没有检查登录，这里都会失败。
 * 业务函数逐个按人核对见 tests/integration/role-matrix.test.ts。
 */
// 只看有没有权限，与屏幕大小无关，不必在手机尺寸上再跑一遍
test.skip(({ isMobile }) => isMobile);
test.describe.configure({ mode: "parallel" });

type Project = Awaited<ReturnType<typeof prepareProject<"in_review">>>;
let project: Project;
const owner = newEmail("owner");
test.beforeAll(async () => {
  project = await prepareProject(owner, "in_review");
});

/** 依次为：数据所属的客户、无关的客户、参与的设计师、没有参与的设计师、管理员。1 能打开，0 显示“没有找到”。 */
const pages: Record<string, string> = {
  "/admin": "00111",
  "/admin/inquiries": "00111",
  "/admin/inquiries/new": "00001",
  "/admin/inquiries/[id]": "00111",
  "/admin/inquiries/[id]/edit": "00101",
  "/admin/quotes": "00111",
  "/admin/quotes/[id]": "00111",
  // 已经发出的报价不能再编辑，会回到只读的详情页
  "/admin/quotes/[id]/edit": "00111",
  "/admin/projects": "00111",
  "/admin/projects/[id]": "00101",
  "/admin/projects/[id]/deliverables/[deliverableId]": "00101",
  "/admin/projects/[id]/finance": "00001",
  "/admin/projects/[id]/finance/contract": "00001",
  "/admin/payments": "00001",
  "/admin/reports": "00001",
  "/admin/customers": "00001",
  "/admin/customers/[id]": "",
  "/admin/content": "00001",
  "/admin/content/faqs": "00001",
  "/admin/content/services": "00001",
  "/admin/content/services/[id]": "",
  "/admin/content/works/new": "00001",
  "/admin/content/works/[id]": "",
  "/admin/content/works/[id]/preview": "",
  "/admin/settings": "00001",
  "/admin/members": "00001",
  "/admin/audit": "00001",
  "/admin/files": "00001",
  "/admin/jobs": "00001",
  "/admin/[...section]": "00000",
  "/portal": "11---",
  "/portal/account": "11---",
  "/portal/account/personal-data": "11---",
  "/portal/messages": "11---",
  "/portal/inquiries": "11---",
  "/portal/inquiries/[id]": "10---",
  "/portal/quotes": "11---",
  "/portal/quotes/[id]": "10---",
  "/portal/projects": "11---",
  "/portal/projects/[id]": "10---",
  "/portal/projects/[id]/deliverables/[deliverableId]": "10---",
  "/portal/[...section]": "00---",
};

const addressOf = (route: string) => {
  const id = /\/(inquiries|quotes|projects)\/\[id\]/.exec(route)?.[1];
  const ids: Record<string, string> = { inquiries: project.inquiryId, quotes: project.quoteId, projects: project.projectId };
  return route
    .replace("[id]", id ? ids[id]! : crypto.randomUUID())
    .replace("[deliverableId]", project.deliverableId)
    .replace("[...section]", "no-such-page");
};

const people: { name: string; signIn: (page: Page) => Promise<unknown> }[] = [
  { name: "数据所属的客户", signIn: (page) => customerLogin(page, owner) },
  { name: "无关的客户", signIn: (page) => customerLogin(page, newEmail("stranger")) },
  { name: "参与的设计师", signIn: (page) => staffPassword(page, project.designer) },
  { name: "没有参与的设计师", signIn: async (page) => staffPassword(page, await createUser("designer", "旁人")) },
  { name: "管理员", signIn: async (page) => adminLogin(page, await createUser("admin", "负责人")) },
];

async function enter(browser: Browser, signIn: (page: Page) => Promise<unknown>) {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": randomIp() } });
  const page = await context.newPage();
  await signIn(page);
  await expect(page).toHaveURL(/\/(portal|admin)$/);
  return { context, page };
}

test("门户和后台的每个页面都写了谁能打开；访客一律先登录", async ({ request }) => {
  const existing = globSync("src/app/{admin,portal}/**/page.tsx").map((path) => path.replace("src/app", "").replace(/\/page\.tsx$/, ""));
  expect(Object.keys(pages).sort()).toEqual(existing.sort());
  for (const route of existing) {
    const response = await request.get(addressOf(route), { maxRedirects: 0 });
    expect(response.status(), route).toBe(307);
    const login = route.startsWith("/admin") ? "/staff/login" : "/login";
    expect(new URL(response.headers().location!, "http://x").pathname, route).toBe(login);
  }
});

for (const [index, { name, signIn }] of people.entries()) {
  test(`${name}逐一打开全部页面`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { context, page } = await enter(browser, signIn);
    const wrong: string[] = [];
    for (const [route, rule] of Object.entries(pages)) {
      // 客户、作品、服务的详情页用不存在的编号，谁都打不开；存在的编号由 role-matrix 测试核对
      const expected = rule[index] ?? "0";
      await page.goto(addressOf(route), { waitUntil: "domcontentloaded" });
      if (expected === "-") {
        // 员工没有门户，回到后台
        await expect(page, route).toHaveURL(/\/admin$/);
        continue;
      }
      const heading = page.getByRole("heading", { level: 1 }).filter({ visible: true }).first();
      await expect(heading, route).toBeVisible();
      const missing = /没有找到/.test(await heading.innerText());
      if (missing !== (expected === "0")) wrong.push(`${route}：${missing ? "打不开" : "打开了"}`);
      if (missing) {
        const html = await page.content();
        for (const secret of [project.title, project.quoteNumber]) {
          if (html.includes(secret)) wrong.push(`${route}：“没有找到”的页面里出现了 ${secret}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    await context.close();
  });
}

type Reference = { exportedName: string; filename: string };
/** 构建结果里登记的全部操作。编号会随页面发给浏览器，任何人都可能拿到。 */
const actionsIn = (area: string) => {
  const manifest = JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8")) as {
    node: Record<string, Reference>;
  };
  return Object.entries(manifest.node)
    .filter(([, { filename }]) => filename.startsWith(`src/app/${area}/`))
    .map(([id, { exportedName }]) => ({ id, name: exportedName }));
};

/** 一份能通过大多数输入检查的内容，编号都是真实存在的。 */
const forged = () => ({
  ...project,
  version: 1,
  memberId: crypto.randomUUID(),
  jobId: crypto.randomUUID(),
  deliveryId: crypto.randomUUID(),
  invoiceId: crypto.randomUUID(),
  faqId: crypto.randomUUID(),
  fileId: project.finalId,
  customerId: crypto.randomUUID(),
  userId: crypto.randomUUID(),
  milestoneId: "",
  assigneeId: crypto.randomUUID(),
  name: "越权",
  email: newEmail("forged"),
  role: "admin",
  type: "rendering",
  content: "越权",
  message: "越权",
  method: "phone",
  visibility: "internal",
  note: "越权",
  reason: "越权",
  comments: ["越权"],
  resolution: "越权",
  count: 1,
  until: "",
  confirmation: owner,
  title: "越权",
  taxNumber: "91330100MA2ABCDE1X",
  amount: "1",
  conclusion: "changes_requested",
  answer: "accepted",
  fileIds: [crypto.randomUUID()],
  from: "in_progress",
  to: "paused",
});

const outcomeOf = async (response: APIResponse) => {
  const body = await response.text();
  if (/"ok":true/.test(body)) return "成功";
  if (/"fieldErrors"/.test(body)) return "输入有误";
  return "拒绝";
};

test("绕过页面直接重放：访客、无关的人用真实编号发送全部操作，没有一个成功", async ({ request, browser }) => {
  test.setTimeout(120_000);
  const origin = "http://127.0.0.1:52888";
  const replay = async (client: Pick<typeof request, "post">, path: string, area: string) => {
    const outcomes: Record<string, string> = {};
    for (const { id, name } of actionsIn(area)) {
      const response = await client.post(path, {
        headers: { "next-action": id, "content-type": "text/plain;charset=UTF-8", origin },
        data: JSON.stringify(name === "saveSettingsAction" ? ["contact", {}] : [forged()]),
        maxRedirects: 0,
      });
      outcomes[name] = await outcomeOf(response);
    }
    return outcomes;
  };
  const stranger = await enter(browser, people[1]!.signIn);
  const outsider = await enter(browser, people[3]!.signIn);
  const attempts = {
    "访客发后台操作": await replay(request, "/", "admin"),
    "访客发门户操作": await replay(request, "/", "portal"),
    "客户发后台操作": await replay(stranger.context.request, "/portal", "admin"),
    "员工发门户操作": await replay(outsider.context.request, "/admin", "portal"),
  };
  for (const [who, outcomes] of Object.entries(attempts)) {
    const results = Object.entries(outcomes);
    expect(results.filter(([, outcome]) => outcome === "成功"), who).toEqual([]);
    // 大部分操作的输入都能通过检查，确实走到了登录和角色判断
    const refused = results.filter(([, outcome]) => outcome === "拒绝").length;
    expect(refused / results.length, `${who}：${JSON.stringify(outcomes)}`).toBeGreaterThan(0.6);
  }
  await stranger.context.close();
  await outsider.context.close();
});

test("文件、导出和个人信息副本的地址也按同样的规则", async ({ browser, request }) => {
  test.setTimeout(90_000);
  const paths = [
    [`/api/files/${project.previewId}/download`, "10101"],
    [`/api/files/${project.previewId}/thumbnail`, "10101"],
    // 还没有确认和结清，客户本人也不能下载正式版（409，不是 404）
    [`/api/files/${project.finalId}/download`, "x0101"],
    ["/api/exports/inquiries", "00001"],
    ["/api/exports/projects", "00001"],
    ["/api/exports/payments", "00001"],
    ["/api/personal-data", "11000"],
  ] as const;
  for (const [path] of paths) {
    const response = await request.get(path, { maxRedirects: 0 });
    // 缩略图是页面里的图片，不能跳到登录页
    if (path.endsWith("/thumbnail")) {
      expect(response.status(), path).toBe(401);
      continue;
    }
    expect(response.status(), path).toBe(302);
    expect(response.headers().location, path).toMatch(/\/login/);
  }
  const wrong: string[] = [];
  for (const [index, { name, signIn }] of people.entries()) {
    const { context } = await enter(browser, signIn);
    for (const [path, rule] of paths) {
      const status = (await context.request.get(path, { maxRedirects: 0 })).status();
      const expected = { "0": [404], "1": [200, 302], x: [409] }[rule[index] as "0" | "1" | "x"];
      if (!expected.includes(status)) wrong.push(`${name} ${path} → ${status}`);
    }
    await context.close();
  }
  expect(wrong).toEqual([]);
});
