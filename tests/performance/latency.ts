import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { eq, sql } from "drizzle-orm";
import { inquiries, projects, users } from "@/db/schema";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { signInAs } from "../support/factory";

/**
 * 大数据量下各列表、搜索、筛选的响应时间（R8-T5，标准为 95% 在 500 毫秒内）。
 * 先用 seed.ts 造数，再启动正式构建，然后：npx tsx tests/performance/latency.ts --url http://127.0.0.1:52988 --out 结果.md
 * 时间从发出请求算到收完整页，包含服务端渲染。
 */
const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://127.0.0.1:52988" },
    out: { type: "string" },
    rounds: { type: "string", default: "40" },
    concurrency: { type: "string", default: "5" },
  },
});
const LIMIT_MS = 500;

const percentile = (sorted: number[], share: number) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)]!;

try {
  const cookieOf = async (email: string) => {
    const [user] = await getDb().select({ id: users.id }).from(users).where(eq(users.email, email));
    return (await signInAs(user!.id)).headers.get("cookie")!;
  };
  // 需求最多的客户，页面最慢
  const { rows } = await getDb().execute<{ email: string }>(
    sql`select u.email from ${projects} p join ${users} u on u.id = p.customer_id group by u.email order by count(*) desc, u.email limit 1`,
  );
  const [project] = await getDb().select().from(projects).where(eq(projects.status, "in_progress")).limit(1);
  const [inquiry] = await getDb().select().from(inquiries).where(eq(inquiries.id, project!.inquiryId));
  const cookies = {
    管理员: await cookieOf("admin@example.com"),
    设计师: await cookieOf("designer1@example.com"),
    客户: await cookieOf(rows[0]!.email),
  };
  const search = (text: string) => encodeURIComponent(text);
  const targets: [keyof typeof cookies, string, string][] = [
    ["管理员", "工作台", "/admin"],
    ["管理员", "询单", "/admin/inquiries"],
    ["管理员", "询单，第 1000 页", "/admin/inquiries?page=1000"],
    ["管理员", "询单，按状态", "/admin/inquiries?status=closed"],
    ["管理员", "询单，搜索编号", `/admin/inquiries?q=${inquiry!.number}`],
    ["管理员", "询单，搜索常见词", `/admin/inquiries?q=${search("大酒店")}`],
    ["管理员", "询单，搜索不存在的词", `/admin/inquiries?q=${search("不存在的项目名")}`],
    ["管理员", "报价", "/admin/quotes"],
    ["管理员", "报价，搜索", `/admin/quotes?q=${search("大桥1")}`],
    ["管理员", "项目", "/admin/projects"],
    ["管理员", "项目，按状态", "/admin/projects?status=completed"],
    ["管理员", "项目，搜索", `/admin/projects?q=${search("古街")}`],
    ["管理员", "收款，未收", "/admin/payments"],
    ["管理员", "收款，已收齐第 500 页", "/admin/payments?state=settled&page=500"],
    ["管理员", "收款，搜索", `/admin/payments?q=${search("大桥")}`],
    ["管理员", "客户", "/admin/customers"],
    ["管理员", "客户，搜索", `/admin/customers?q=${search("第123")}`],
    ["管理员", "看板", "/admin/reports"],
    ["管理员", "审计日志", "/admin/audit"],
    ["管理员", "审计日志，第 5000 页", "/admin/audit?page=5000"],
    ["管理员", "审计日志，按对象", "/admin/audit?type=inquiry"],
    ["管理员", "文件", "/admin/files"],
    ["管理员", "任务", "/admin/jobs"],
    ["管理员", "询单详情", `/admin/inquiries/${inquiry!.id}`],
    ["管理员", "项目详情", `/admin/projects/${project!.id}`],
    ["管理员", "合同与收款", `/admin/projects/${project!.id}/finance`],
    ["设计师", "工作台", "/admin"],
    ["设计师", "询单", "/admin/inquiries"],
    ["设计师", "项目", "/admin/projects"],
    ["客户", "概览", "/portal"],
    ["客户", "我的需求", "/portal/inquiries"],
    ["客户", "我的报价", "/portal/quotes"],
    ["客户", "我的项目", "/portal/projects"],
  ];

  const rounds = Number(values.rounds);
  const lines: string[] = [];
  const all: number[] = [];
  let slow = 0;
  for (const [who, name, path] of targets) {
    const request = async () => {
      const startedAt = performance.now();
      const response = await fetch(`${values.url}${path}`, { headers: { cookie: cookies[who] }, redirect: "manual" });
      const body = await response.text();
      if (response.status !== 200 || !body.includes("<h1")) throw new Error(`${path} 返回 ${response.status}`);
      return performance.now() - startedAt;
    };
    await request(); // 第一次要加载代码，不计入
    const times: number[] = [];
    let left = rounds;
    await Promise.all(
      Array.from({ length: Number(values.concurrency) }, async () => {
        while (left-- > 0) times.push(await request());
      }),
    );
    times.sort((a, b) => a - b);
    all.push(...times);
    const p95 = percentile(times, 0.95);
    if (p95 > LIMIT_MS) slow += 1;
    lines.push(
      `| ${who} | ${name} | ${Math.round(percentile(times, 0.5))} | ${Math.round(p95)} | ${Math.round(times.at(-1)!)} | ${p95 <= LIMIT_MS ? "达标" : "**超标**"} |`,
    );
    console.log(lines.at(-1));
  }
  all.sort((a, b) => a - b);
  const summary = `共 ${all.length} 次请求，同时 ${values.concurrency} 个：中位数 ${Math.round(percentile(all, 0.5))} 毫秒，95% 在 ${Math.round(percentile(all, 0.95))} 毫秒内，最慢 ${Math.round(all.at(-1)!)} 毫秒；${slow === 0 ? "每一页都达标" : `${slow} 页超标`}。`;
  console.log(summary);
  if (values.out) {
    await writeFile(
      values.out,
      `# 大数据量下的响应时间（R8-T5）\n\n${summary}\n\n| 身份 | 页面 | 中位数（毫秒） | 95%（毫秒） | 最慢（毫秒） | 结果 |\n|---|---|---|---|---|---|\n${lines.join("\n")}\n`,
    );
  }
  if (slow > 0) process.exitCode = 1;
} finally {
  await closeBoss();
  await closeDb();
}
