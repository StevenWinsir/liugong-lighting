import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { adminServiceHref, routes } from "@/config/routes";
import { listManagedServices } from "@/modules/content";
import { requireStaff } from "../../../_data/session";
import { ContentNav } from "../content-nav";

export const metadata: Metadata = { title: "服务项" };

export default async function ServicesPage() {
  const actor = await requireStaff("content.manage");
  const services = await listManagedServices(actor);
  return (
    <>
      <h1 className="text-h1">内容</h1>
      <div className="mt-5">
        <ContentNav current={routes.adminServices} />
      </div>
      <p className="mt-5 max-w-prose">
        官网“承办业务”的内容。服务项与询单、报价里的服务类型一一对应，所以只能修改，不能增加或删除。
      </p>
      <div className="mt-4 rounded-card bg-background">
        <Table label="服务项">
          <thead>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>一句话说明</TableHead>
              <TableHead numeric>排序</TableHead>
            </TableRow>
          </thead>
          <tbody>
            {services.map((service) => (
              <TableRow key={service.id}>
                <TableCell>
                  <Link
                    href={adminServiceHref(service.id)}
                    className="inline-flex min-h-11 items-center font-medium text-link underline underline-offset-4"
                  >
                    {service.name}
                  </Link>
                </TableCell>
                <TableCell>
                  {service.isPublished ? (
                    <Badge tone="success">已发布</Badge>
                  ) : (
                    <Badge>未发布</Badge>
                  )}
                </TableCell>
                <TableCell className="min-w-60 whitespace-normal">{service.summary}</TableCell>
                <TableCell numeric>{service.sortOrder}</TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </div>
    </>
  );
}
