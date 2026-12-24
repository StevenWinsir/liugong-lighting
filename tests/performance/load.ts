import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { eq, sql } from "drizzle-orm";
import { inquiries, projects, users } from "@/db/schema";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { signInAs } from "../support/factory";
import { inquiryInput } from "../support/inquiries";

/**
 * 50 并发持续 10 分钟（R8-T6，标准为错误率低于 0.1%，内存无持续上升）。
 * npx tsx tests/performance/load.ts --pid Web进程号 --worker-pid Worker进程号 --minutes 10 --out 结果.md
 * 每个并发收到响应后立即发下一个，中间不停顿，比 50 个真人同时使用重得多。
 * 直接访问网站端口，不经过 Nginx，否则测到的是限流。
 */
const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://127.0.0.1:52988" },
    out: { type: "string" },
    pid: { type: "string" },
    "worker-pid": { type: "string" },
    minutes: { type: "string", default: "10" },
    concurrency: { type: "string", default: "50" },
  },
});
const duration = Number(values.minutes) * 60_000;

const memoryOf = (pid?: string) =>
  pid ? Math.round(Number(execFileSync("ps", ["-o", "rss=", "-p", pid]).toString().trim()) / 1024) : 0;
const percentile = (sorted: number[], share: number) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)] ?? 0;
const average = (items: number[]) => Math.round(items.reduce((sum, item) => sum + item, 0) / Math.max(1, items.length));
const pick = <T>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)]!;

const manifest = JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8")) as {
  node: Record<string, { exportedName: string }>;
};
const submitAction = Object.entries(manifest.node).find(([, { exportedName }]) => exportedName === "submitInquiryAction")![0];

type Sample = { at: number; kind: string; ms: number; error?: string };
const samples: Sample[] = [];
const memory: { at: number; web: number; worker: number }[] = [];

try {
  const db = getDb();
  const cookieOf = async (id: string) => (await signInAs(id)).headers.get("cookie")!;
  const idOf = async (email: string) => (await db.select().from(users).where(eq(users.email, email)))[0]!.id;
  const [admin, designer] = [await cookieOf(await idOf("admin@example.com")), await cookieOf(await idOf("designer1@example.com"))];
  const owners = await db.select({ id: projects.id, customerId: projects.customerId }).from(projects).orderBy(sql`random()`).limit(20);
  const customers = await Promise.all(owners.map(async ({ id, customerId }) => ({ project: id, cookie: await cookieOf(customerId!) })));
  const details = await db.select({ id: inquiries.id }).from(inquiries).orderBy(sql`random()`).limit(200);

  /** 各类访问的比例：官网 55%，客户门户 20%，后台 20%，提交需求 5%。 */
  const visit = (): { kind: string; path: string; init?: RequestInit } => {
    const dice = Math.random();
    if (dice < 0.55) return { kind: "官网", path: pick(["/", "/works", "/services", "/about", "/process", "/inquiry", "/works?building=hotel"]) };
    if (dice < 0.75) {
      const { cookie, project } = pick(customers);
      const path = pick(["/portal", "/portal/projects", "/portal/quotes", "/portal/inquiries", `/portal/projects/${project}`]);
      return { kind: "客户门户", path, init: { headers: { cookie } } };
    }
    if (dice < 0.95) {
      const page = Math.ceil(Math.random() * 300);
      const path = pick([
        "/admin",
        `/admin/inquiries?page=${page}`,
        `/admin/inquiries?q=${encodeURIComponent("大酒店")}`,
        `/admin/inquiries/${pick(details).id}`,
        "/admin/projects",
        "/admin/quotes",
      ]);
      return { kind: "后台", path, init: { headers: { cookie: pick([admin, designer]) } } };
    }
    return {
      kind: "提交需求",
      path: "/inquiry",
      init: {
        method: "POST",
        headers: {
          "next-action": submitAction,
          "content-type": "text/plain;charset=UTF-8",
          origin: values.url,
          "x-real-ip": `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 256)).join(".")}`,
        },
        body: JSON.stringify([inquiryInput({ email: `load-${randomUUID()}@example.com` })]),
      },
    };
  };

  const startedAt = Date.now();
  const measure = () =>
    memory.push({ at: Date.now() - startedAt, web: memoryOf(values.pid), worker: memoryOf(values["worker-pid"]) });
  measure();
  const timer = setInterval(measure, 5_000);
  await Promise.all(
    Array.from({ length: Number(values.concurrency) }, async () => {
      while (Date.now() - startedAt < duration) {
        const { kind, path, init } = visit();
        const sentAt = performance.now();
        const sample: Sample = { at: Date.now() - startedAt, kind, ms: 0 };
        try {
          const response = await fetch(values.url + path, { redirect: "manual", signal: AbortSignal.timeout(30_000), ...init });
          const body = await response.text();
          if (response.status !== 200) sample.error = `${path} 返回 ${response.status}`;
          else if (kind === "提交需求" ? !body.includes('"ok":true') : !body.includes("</html>")) sample.error = `${path} 内容不完整：${body.slice(-200)}`;
        } catch (error) {
          sample.error = `${path} ${error instanceof Error ? error.message : String(error)}`;
        }
        sample.ms = performance.now() - sentAt;
        samples.push(sample);
      }
    }),
  );
  clearInterval(timer);
  measure();

  const errors = samples.filter(({ error }) => error);
  const rate = (errors.length / samples.length) * 100;
  const kinds = [...new Set(samples.map(({ kind }) => kind))].map((kind) => {
    const times = samples.filter((sample) => sample.kind === kind).map(({ ms }) => ms).sort((a, b) => a - b);
    const failed = errors.filter((sample) => sample.kind === kind).length;
    return `| ${kind} | ${times.length} | ${failed} | ${Math.round(percentile(times, 0.5))} | ${Math.round(percentile(times, 0.95))} | ${Math.round(percentile(times, 0.99))} |`;
  });
  const minutes = Array.from({ length: Math.ceil(duration / 60_000) }, (_, minute) => {
    const within = ({ at }: { at: number }) => Math.floor(at / 60_000) === minute;
    const used = memory.filter(within);
    const requests = samples.filter(within);
    const web = used.map((item) => item.web);
    return `| ${minute + 1} | ${requests.length} | ${requests.filter(({ error }) => error).length} | ${average(web)} | ${Math.max(...web)} | ${average(used.map(({ worker }) => worker))} |`;
  });
  const report = `# 50 并发压力测试（R8-T6）

${new Date(startedAt).toISOString()} 开始，持续 ${values.minutes} 分钟，${values.concurrency} 个并发，收到响应后立即发下一个。

- 共 ${samples.length} 次请求，平均每秒 ${Math.round(samples.length / (duration / 1000))} 次
- 失败 ${errors.length} 次，错误率 ${rate.toFixed(3)}%（标准低于 0.1%）

| 访问 | 次数 | 失败 | 中位数（毫秒） | 95%（毫秒） | 99%（毫秒） |
|---|---|---|---|---|---|
${kinds.join("\n")}

## 每分钟的内存（MB）

| 分钟 | 请求数 | 失败 | Web 平均 | Web 最高 | Worker 平均 |
|---|---|---|---|---|---|
${minutes.join("\n")}
${errors.length > 0 ? `\n## 失败举例\n\n${errors.slice(0, 10).map(({ error }) => `- ${error}`).join("\n")}\n` : ""}`;
  console.log(report);
  if (values.out) await writeFile(values.out, report);
  if (rate >= 0.1) process.exitCode = 1;
} finally {
  await closeBoss();
  await closeDb();
}
