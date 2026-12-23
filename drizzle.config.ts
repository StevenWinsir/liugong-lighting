import { defineConfig } from "drizzle-kit";

// 只用于生成迁移文件，不连接数据库。执行迁移用 npm run db:migrate。
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./src/db/migrations",
});
