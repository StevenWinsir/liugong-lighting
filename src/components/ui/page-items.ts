/** 要显示的页码：首页、末页、当前页及其前后一页，其余用 gap 代替。 */
export function pageItems(page: number, pageCount: number): Array<number | "gap"> {
  const shown = [...new Set([1, page - 1, page, page + 1, pageCount])]
    .filter((item) => item >= 1 && item <= pageCount)
    .sort((a, b) => a - b);
  return shown.flatMap((item, index) => {
    const skipped = item - (shown[index - 1] ?? 0) - 1;
    // 只隔一页时直接显示那一页，省略号并不更短
    if (skipped === 1) return [item - 1, item];
    return skipped > 1 ? ["gap" as const, item] : [item];
  });
}
