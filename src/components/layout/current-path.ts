/** 是否位于该栏目。exact 用于概览、工作台这类路径是其他栏目前缀的项。 */
export function isCurrentPath(pathname: string, href: string, exact = false): boolean {
  return pathname === href || (!exact && pathname.startsWith(`${href}/`));
}
