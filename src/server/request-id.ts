export const REQUEST_ID_HEADER = "x-request-id";

const VALID_REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

/** 沿用 Nginx 传入的编号；没有或格式不对时新建，避免外部内容混进日志。 */
export function resolveRequestId(incoming: string | null | undefined): string {
  return incoming && VALID_REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
}

/** Proxy 写入的当前页面路径，用于登录失效时带回原地址。每次都覆盖，外部传入的无效。 */
export const CURRENT_PATH_HEADER = "x-current-path";
