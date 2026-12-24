import "server-only";

/** 列表页的网址参数：同名参数只取第一个。非法值由各列表的规则回退到默认值。 */
export async function readSearchParams(
  searchParams: Promise<Record<string, string | string[] | undefined>>,
): Promise<Record<string, string | undefined>> {
  const entries = Object.entries(await searchParams);
  return Object.fromEntries(
    entries.map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
  );
}

/** 拼出列表页地址，空值不写进网址。 */
export function listHref(path: string, params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  return query.size > 0 ? `${path}?${query}` : path;
}
