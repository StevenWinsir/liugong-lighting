import { vi } from "vitest";
import { testEnv } from "./env";

/** 集成测试连接真实的测试库，地址由外部提供；其余变量用固定值，不受本机 .env.local 影响。 */
for (const [name, value] of Object.entries({ ...testEnv, LOG_LEVEL: "fatal" })) {
  if (name !== "DATABASE_URL") vi.stubEnv(name, value);
}
