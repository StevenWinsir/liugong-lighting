import { Inbox, Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { optionsOf, type Option } from "@/components/form/options";
import { Button } from "@/components/ui/button";
import { FilterLinks } from "@/components/ui/filter-links";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { buildingTypes, serviceTypes } from "@/config/business";
import { routes } from "@/config/routes";
import { inquiryWorkflow } from "@/config/workflow";
import { can, listStaff } from "@/modules/identity";
import { inquiryListSchema, listInquiries, type InquiryStatus } from "@/modules/inquiry";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireStaff } from "../../_data/session";
import { InquiryTable } from "../_components/inquiry-table";

export const metadata: Metadata = { title: "询单" };

/** 下拉不能有空值，用它表示不限，查询时会被忽略 */
const ANY = "any";

export default async function InquiriesPage({ searchParams }: PageProps<"/admin/inquiries">) {
  const actor = await requireStaff("inquiry.view");
  const query = inquiryListSchema.parse(await readSearchParams(searchParams));
  const [{ items, counts, total, pageCount }, staff] = await Promise.all([
    listInquiries(actor, query),
    listStaff(),
  ]);
  const { status, assignee, service, building, follow, q } = query;
  const conditions = { assignee, service, building, follow, q };
  const hrefFor = (target: { status?: InquiryStatus; page?: number }) =>
    listHref(routes.adminInquiries, { ...conditions, ...target });
  const filtered = Object.values({ ...conditions, status }).some(Boolean);
  const statuses = Object.entries(inquiryWorkflow) as [InquiryStatus, { label: string }][];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1">询单</h1>
        {can(actor, "inquiry.createForCustomer") ? (
          <Button asChild>
            <Link href={routes.adminInquiryNew}>
              <Plus aria-hidden className="size-5" />
              代客户录入
            </Link>
          </Button>
        ) : null}
      </div>

      {/* key：点“清除条件”后下拉回到初始值 */}
      <Form
        key={JSON.stringify(conditions)}
        action={routes.adminInquiries}
        role="search"
        className="mt-6 flex flex-wrap items-end gap-3"
      >
        {status ? <input type="hidden" name="status" value={status} /> : null}
        {query.follow ? <input type="hidden" name="follow" value={query.follow} /> : null}
        <label className="min-w-60 grow text-sm font-medium text-heading">
          搜索
          <Input
            type="search"
            name="q"
            defaultValue={query.q}
            placeholder="编号、联系人、电话、项目、城市"
            className="mt-1"
          />
        </label>
        <Condition
          name="assignee"
          label="负责人"
          value={query.assignee}
          options={[
            { value: "mine", label: "我负责的" },
            { value: "none", label: "未分派" },
            ...staff.map(({ id, name }) => ({ value: id, label: name })),
          ]}
        />
        <Condition
          name="service"
          label="所需服务"
          value={query.service}
          options={optionsOf(serviceTypes)}
        />
        <Condition
          name="building"
          label="建筑类型"
          value={query.building}
          options={optionsOf(buildingTypes)}
        />
        <Button type="submit" variant="secondary">
          <Search aria-hidden className="size-5" />
          筛选
        </Button>
        {filtered ? (
          <Button asChild variant="ghost">
            <Link href={routes.adminInquiries}>清除条件</Link>
          </Button>
        ) : null}
      </Form>

      <div className="mt-5">
        <FilterLinks
          label="按状态筛选"
          items={[
            { label: "全部", href: hrefFor({}), active: !status, count: total },
            ...statuses.map(([key, { label }]) => ({
              label,
              href: hrefFor({ status: key }),
              active: status === key,
              count: counts[key],
            })),
          ]}
        />
      </div>

      <div className="mt-4">
        {items.length > 0 ? (
          <InquiryTable label="询单列表" items={items} />
        ) : (
          <EmptyState
            icon={Inbox}
            title={filtered ? "没有符合条件的询单" : "还没有询单"}
            description={
              filtered
                ? "换个条件，或清除条件查看全部。"
                : "客户在官网提交需求后会出现在这里。打电话或加微信来的客户，由管理员代为录入。"
            }
          />
        )}
      </div>
      <div className="mt-4">
        <Pagination
          page={query.page}
          pageCount={pageCount}
          hrefFor={(page) => hrefFor({ status, page })}
        />
      </div>
    </>
  );
}

function Condition({
  name,
  label,
  value,
  options,
}: {
  name: string;
  label: string;
  value?: string;
  options: Option[];
}) {
  return (
    <div className="relative w-40 text-sm font-medium text-heading">
      <span aria-hidden>{label}</span>
      <Select
        name={name}
        aria-label={label}
        defaultValue={value ?? ANY}
        options={[{ value: ANY, label: "不限" }, ...options]}
        className="mt-1"
      />
    </div>
  );
}
