// 故意违规：配置层反向引用基础设施层，并直接读取环境变量。用来确认 CI 能拦住，下一个提交删除。
import { getLogger } from "@/server/logger";

export const broken = { logger: getLogger, url: process.env.DATABASE_URL };
