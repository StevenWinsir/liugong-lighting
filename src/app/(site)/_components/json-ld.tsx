import { getAppBaseUrl } from "@/config/env";
import { routes } from "@/config/routes";
import { site } from "@/config/site";

type Thing = { "@type": string } & Record<string, unknown>;

/**
 * 结构化数据，字段只填真实信息（handoff 8.3）。
 * “<”换成转义写法，后台填写的内容里即使有 </script> 也不会提前结束标签。
 */
export function JsonLd({ data }: { data: Thing }) {
  const json = JSON.stringify({ "@context": "https://schema.org", ...data });
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json.replace(/</g, "\\u003c") }}
    />
  );
}

/** 结构化数据要求完整网址。构建时没有配置网站地址则保留路径。 */
export const absoluteUrl = (path: string): string => {
  const base = getAppBaseUrl();
  return base ? new URL(path, base).href : path;
};

export const breadcrumbData = (items: ReadonlyArray<{ label: string; href?: string }>): Thing => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map(({ label, href }, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: label,
    ...(href && { item: absoluteUrl(href) }),
  })),
});

/** 工作室。电话和地址没有填写时不输出。 */
export const studioData = (contact?: { phone: string; address: string }): Thing => ({
  "@type": "Organization",
  "@id": `${absoluteUrl(routes.home)}#studio`,
  name: site.name,
  url: absoluteUrl(routes.home),
  logo: absoluteUrl("/apple-icon.png"),
  ...(contact?.phone && { telephone: contact.phone }),
  ...(contact?.address && { address: contact.address }),
});
