/** 日志脱敏：按字段名整体隐藏密钥，按内容遮盖手机号、邮箱和连接地址中的密码。 */
const HIDDEN = "[已隐藏]";
const SENSITIVE_KEY = /passw|secret|token|authorization|cookie|api[-_]?key|encryption[-_]?key|database[-_]?url|verification[-_]?code/i;
const MAX_DEPTH = 8;

const URL_CREDENTIALS = /([a-z][a-z0-9+.-]*:\/\/)[^\s/@]*:[^\s/]*@/gi;
const EMAIL = /([a-z0-9])[a-z0-9._+-]*(?:@|%40)([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;
/** 允许 +86 前缀以及 138-0013-8000、138 0013 8000 这样的写法 */
const MOBILE = /(?<!\d)(1[3-9]\d)[ -]?\d{4}[ -]?(\d{4})(?!\d)/g;
const BEARER = /(bearer\s+)[\w.~+/=-]+/gi;
/** 数据库报错会附带查询参数，其中可能有会话令牌、客户资料，整段隐藏 */
const QUERY_PARAMS = /^params: [\s\S]*?(?=\n\s+at |$(?![\s\S]))/gm;
const SENSITIVE_QUERY = /([?&](?:token|code|key|secret|password|signature|q-signature|q-ak|x-cos-security-token)=)[^&\s#]+/gi;

export function redactText(text: string): string {
  return text
    .replace(URL_CREDENTIALS, `$1${HIDDEN}@`)
    .replace(QUERY_PARAMS, `params: ${HIDDEN}`)
    .replace(BEARER, `$1${HIDDEN}`)
    .replace(SENSITIVE_QUERY, `$1${HIDDEN}`)
    .replace(EMAIL, "$1***@$2")
    .replace(MOBILE, "$1****$2");
}

export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return redactText(value);
  if (typeof value === "number" || typeof value === "bigint") {
    const text = String(value);
    const masked = redactText(text);
    return masked === text ? value : masked;
  }
  if (typeof value !== "object" || value === null) return value;
  if (value instanceof Date) return value;
  if (depth >= MAX_DEPTH || seen.has(value)) return "[已省略]";
  seen.add(value);

  if (value instanceof Error) {
    const { name, message, stack, cause } = value;
    const extra = Object.fromEntries(
      Object.entries(value).filter(([key]) => key === "code" || key === "digest"),
    );
    return redact({ name, message, stack, ...extra, ...(cause ? { cause } : {}) }, depth, seen);
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1, seen));

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEY.test(key) ? HIDDEN : redact(item, depth + 1, seen),
    ]),
  );
}
