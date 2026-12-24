import type { Metadata } from "next";
import { Inbox } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { requireCustomer } from "../_data/session";

export const metadata: Metadata = { title: "客户门户" };

export default async function PortalHome() {
  const actor = await requireCustomer();
  return (
    <>
      <h1 className="text-h1">{actor.name ? `${actor.name}，您好` : "您好"}</h1>
      <div className="mt-6">
        <EmptyState
          icon={Inbox}
          title="还没有需求记录"
          description="提交项目需求后，进展、报价和成果都会显示在这里。"
          action={
            <Button asChild>
              <Link href={routes.inquiry}>提交需求</Link>
            </Button>
          }
        />
      </div>
    </>
  );
}
