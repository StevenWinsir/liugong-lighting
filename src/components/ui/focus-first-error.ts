/** 提交失败后把焦点移到第一个出错的控件，见 handoff 7.6。返回是否找到。 */
export function focusFirstError(form: HTMLElement): boolean {
  const invalid = form.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (!invalid) return false;
  const focusable = invalid.matches("input, textarea, select, button")
    ? invalid
    : invalid.querySelector<HTMLElement>("button, input");
  focusable?.focus();
  return Boolean(focusable);
}
