import type { Env } from "./env";

type Source = Pick<
  Env,
  "COS_PUBLIC_DOMAIN" | "COS_PRIVATE_DOMAIN" | "COS_PRIVATE_BUCKET" | "COS_REGION"
>;

/**
 * 内容安全策略（handoff 16.1）：页面只能加载本站和两个存储桶的内容，不能被别的网站嵌入。
 * 官网页面预先生成，没有一次一变的随机数可用，所以允许页面内联脚本；外部脚本一律不允许。
 */
export function contentSecurityPolicy(env: Source, { devServer = false } = {}): string {
  // 真实环境直传用 COS 默认域名，本机替身用自己的地址
  const upload = env.COS_PRIVATE_DOMAIN.startsWith("http:")
    ? env.COS_PRIVATE_DOMAIN
    : `https://${env.COS_PRIVATE_BUCKET}.cos.${env.COS_REGION}.myqcloud.com`;
  const policy: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 开发服务器的报错信息和热更新需要 eval
    "script-src": ["'self'", "'unsafe-inline'", ...(devServer ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", env.COS_PUBLIC_DOMAIN, env.COS_PRIVATE_DOMAIN],
    "font-src": ["'self'"],
    "connect-src": ["'self'", upload],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-src": ["'none'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(policy)
    .map(([name, values]) => [name, ...values].join(" "))
    .join("; ");
}
