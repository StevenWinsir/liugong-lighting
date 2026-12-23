/** 拨号链接只保留数字和开头的加号。 */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/(?!^\+)\D/g, "")}`;
}
