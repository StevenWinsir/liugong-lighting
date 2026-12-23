/** 键盘用户跳过导航。每套布局的 main 都要带上这个 id。 */
export const MAIN_ID = "main";

export function SkipLink() {
  return (
    <a
      href={`#${MAIN_ID}`}
      className="sr-only z-50 rounded-control bg-primary px-5 py-3 text-on-primary focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
    >
      跳到主要内容
    </a>
  );
}
