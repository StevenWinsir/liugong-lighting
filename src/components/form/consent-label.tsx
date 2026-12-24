import Link from "next/link";
import { legalNavigation } from "@/config/navigation";

/** 协议勾选项的文字，链接在新窗口打开，不丢已填内容（handoff 16.2）。 */
export function ConsentLabel() {
  return (
    <>
      我已阅读并同意
      {legalNavigation.map(({ label, href }) => (
        <Link
          key={href}
          href={href}
          target="_blank"
          className="text-link underline underline-offset-4"
        >
          《{label}》
        </Link>
      ))}
    </>
  );
}
