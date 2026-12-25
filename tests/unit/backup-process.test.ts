import { createWriteStream } from "node:fs";
import { describe, expect, it } from "vitest";
import { pipeline } from "@/server/backup/process";

/** 备份和恢复靠几个命令用管道接起来。出错时必须马上报出来，不能一直等（R8-T8）。 */
const sh = (script: string) => ({ command: "sh", args: ["-c", script] });
const toNull = () => ({ output: createWriteStream("/dev/null") });

describe("用管道连接的命令", () => {
  it("前一个输出很多后报错，后一个还没开始读：立即报错，不卡住", async () => {
    // 私钥不对时，openssl 先吐出一段乱码再报错，pg_restore 可能还在启动
    const run = (bytes: number) => pipeline([sh(`head -c ${bytes} /dev/zero; echo 解密失败 >&2; exit 4`), sh("sleep 1")]);
    await Promise.all([200_000, 400_000, 1_000_000].map((bytes) => expect(run(bytes)).rejects.toThrow("解密失败")));
  });

  it("后一个没读完就失败：立即报错，不卡住", async () => {
    await expect(pipeline([sh("head -c 20000000 /dev/zero"), sh("echo 写不进去 >&2; exit 1")])).rejects.toThrow("写不进去");
  });

  it("都成功时数据完整通过", async () => {
    const steps = [sh("head -c 5000000 /dev/zero"), sh('test "$(wc -c)" -eq 5000000')];
    await expect(pipeline(steps, toNull())).resolves.toBeUndefined();
  });
});
