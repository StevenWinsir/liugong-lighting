import { spawn, type ChildProcess } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import { pipeline as streamPipeline } from "node:stream/promises";

/** 连接参数经环境传给 PostgreSQL 工具，密码不出现在进程列表里。 */
export function postgresEnv(databaseUrl: string, database?: string): NodeJS.ProcessEnv {
  const url = new URL(databaseUrl);
  const sslMode = url.searchParams.get("sslmode");
  return {
    NODE_ENV: "production",
    // 前一项是本机开发用的 Homebrew 目录，服务器上没有
    PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: database ?? decodeURIComponent(url.pathname.slice(1)),
    ...(sslMode && { PGSSLMODE: sslMode }),
  };
}

type Step = { command: string; args: string[]; env?: NodeJS.ProcessEnv };

/** 依次用管道连接几个命令，任何一个失败都算失败，错误里带上最先失败的那个的报错文字。 */
export async function pipeline(
  steps: readonly Step[],
  { input, output }: { input?: Readable; output?: Writable } = {},
): Promise<void> {
  const children = steps.map(({ command, args, env }) =>
    spawn(command, args, {
      env: env ?? { NODE_ENV: "production", PATH: postgresEnv("postgres://x").PATH },
      stdio: ["pipe", "pipe", "pipe"],
    }),
  );
  const failures: string[] = [];
  const results = children.map((child, index) =>
    finished(child, steps[index]!.command).catch((error: Error) => {
      failures.push(error.message);
      // 一个失败，其余的也停下，不留下等待数据的进程
      for (const other of children) other.kill();
    }),
  );
  // 后一个命令提前退出时，前一个写入会出错；以各命令自己的退出码为准
  for (const { stdin } of children) stdin.on("error", () => undefined);
  if (input) input.pipe(children[0]!.stdin);
  else children[0]!.stdin.end();
  children.slice(1).forEach((child, index) => {
    const { stdout } = children[index]!;
    stdout.pipe(child.stdin);
    // 后一个命令停下后，前一个剩下的输出要读完丢掉，否则永远等不到它关闭，会一直卡住
    child.stdin.on("close", () => stdout.resume());
  });
  const last = children.at(-1)!;
  const written = output && streamPipeline(last.stdout, output).catch((error: Error) => void failures.push(error.message));
  if (!output) last.stdout.resume();
  await Promise.all(results);
  // 命令失败时输出可能永远不会正常结束，直接关闭
  if (failures.length > 0) {
    input?.destroy();
    output?.destroy();
    throw new Error(failures[0]);
  }
  await written;
  if (failures.length > 0) throw new Error(failures[0]);
}

function finished(child: ChildProcess, command: string): Promise<void> {
  let errors = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    if (errors.length < 2000) errors += chunk.toString();
  });
  return new Promise((resolve, reject) => {
    child.on("error", (error) => reject(new Error(`${command} 无法执行：${error.message}`)));
    child.on("close", (code, signal) =>
      code === 0 ? resolve() : reject(new Error(`${command} 失败（${code ?? signal}）：${errors.trim()}`)),
    );
  });
}
