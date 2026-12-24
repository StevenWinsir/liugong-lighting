import type { ReactNode } from "react";
import { Container } from "@/components/layout/container";
import { Phrase } from "@/components/phrase";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { routes } from "@/config/routes";
import { breadcrumbData, JsonLd } from "./json-ld";

export type Crumb = { label: string; href?: string };

/** 首页以外各页的开头：面包屑、标题和一句说明。面包屑同时输出给搜索引擎。 */
export function PageHeading({
  title,
  intro,
  parents = [],
  children,
}: {
  title: string;
  intro?: string;
  /** 首页与本页之间的上级页面 */
  parents?: readonly Crumb[];
  children?: ReactNode;
}) {
  const crumbs = [{ label: "首页", href: routes.home }, ...parents, { label: title }];
  return (
    <Container className="pt-6 md:pt-8">
      <JsonLd data={breadcrumbData(crumbs)} />
      <Breadcrumb items={crumbs} />
      <h1 className="mt-4 text-h1 md:mt-6">
        <Phrase>{title}</Phrase>
      </h1>
      {intro ? <p className="mt-3 max-w-prose">{intro}</p> : null}
      {children}
    </Container>
  );
}
