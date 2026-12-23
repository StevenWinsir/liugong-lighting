import { assertBuildEnv, EnvError } from "@/config/env";

try {
  assertBuildEnv();
} catch (error) {
  if (!(error instanceof EnvError)) throw error;
  console.error(`[build] ${error.message}`);
  process.exit(1);
}
