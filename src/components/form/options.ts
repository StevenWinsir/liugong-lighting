export type Option = { value: string; label: string };

/** 把“键：显示文字”的配置转成下拉和多选的选项，顺序不变。 */
export const optionsOf = (labels: Readonly<Record<string, string>>): Option[] =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));
