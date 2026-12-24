import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Container } from "@/components/layout/container";
import { LoadingArea, Skeleton } from "@/components/ui/skeleton";
import { Alert } from "@/components/ui/alert";
import { routes } from "@/config/routes";
import { uploadableScenes } from "@/modules/file";
import { getCurrentActor } from "../../_data/session";
import { ServiceDemo } from "./service-demo";

export const metadata: Metadata = { title: "公共能力调试页" };

/** 上传、下载、通知的调试页（handoff R4）。与展示页一样，生产环境由 src/proxy.ts 拦截。 */
export default function ServicesPage() {
  return (
    <main>
      <Container className="py-10">
        <h1 className="text-h1">公共能力调试页</h1>
        <p className="mt-2 max-w-prose">
          用来试上传、下载和通知，正式页面在后续各轮建立。生产环境无法访问本页。
        </p>
        <Suspense
          fallback={
            <LoadingArea className="mt-8">
              <Skeleton className="h-40" />
            </LoadingArea>
          }
        >
          <Demo />
        </Suspense>
      </Container>
    </main>
  );
}

async function Demo() {
  const actor = await getCurrentActor();
  if (!actor) {
    return (
      <Alert title="请先登录，再回到本页" className="mt-8">
        <Link href={routes.login} className="mr-4 text-link underline">
          客户登录
        </Link>
        <Link href={routes.staffLogin} className="text-link underline">
          员工登录
        </Link>
      </Alert>
    );
  }
  return (
    <ServiceDemo
      scenes={uploadableScenes(actor)}
      inboxHref={actor.role === "customer" ? routes.portalMessages : routes.admin}
    />
  );
}
