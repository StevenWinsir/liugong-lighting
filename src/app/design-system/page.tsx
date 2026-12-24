import Link from "next/link";
import type { ReactNode } from "react";
import { DayNightCompare } from "@/components/business/day-night-compare";
import { DeliverablePanel } from "@/components/business/deliverable-panel";
import { Money } from "@/components/business/money";
import { StatusBadge } from "@/components/business/status-badge";
import { Timeline } from "@/components/business/timeline";
import { WorkCard } from "@/components/business/work-card";
import { Logo } from "@/components/brand/logo";
import { Container } from "@/components/layout/container";
import { MAIN_ID, SkipLink } from "@/components/layout/skip-link";
import { Accordion } from "@/components/ui/accordion";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { DateInput, Input, Textarea } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { drawingNotice } from "@/config/page-content";
import { routes } from "@/config/routes";
import {
  deliverableWorkflow,
  fileWorkflow,
  inquiryWorkflow,
  projectWorkflow,
  quoteWorkflow,
} from "@/config/workflow";
import {
  AsyncStates,
  ChoiceDemos,
  FormDemo,
  OverlayDemos,
  SelectDemos,
  TagDemos,
} from "./_components/demos";
import { previews } from "./_components/preview-navigation";
import { sampleImages } from "./_components/sample-images";
import { TokenValue } from "./_components/token-value";
import { UploadPanelDemo } from "./_components/upload-demo";
import { ViewerDemo } from "./_components/viewer-demo";

/** 类名写全，Tailwind 才能识别。 */
const colorGroups = [
  {
    name: "背景",
    colors: [
      ["background", "bg-background"],
      ["surface", "bg-surface"],
      ["hover", "bg-hover"],
      ["inverse", "bg-inverse"],
      ["inverse-raised", "bg-inverse-raised"],
    ],
  },
  {
    name: "文字",
    colors: [
      ["heading", "bg-heading"],
      ["body", "bg-body"],
      ["muted", "bg-muted"],
      ["link", "bg-link"],
      ["on-inverse", "bg-on-inverse"],
      ["on-inverse-muted", "bg-on-inverse-muted"],
    ],
  },
  {
    name: "操作与边框",
    colors: [
      ["primary", "bg-primary"],
      ["primary-hover", "bg-primary-hover"],
      ["accent", "bg-accent"],
      ["accent-hover", "bg-accent-hover"],
      ["border", "bg-border"],
      ["control", "bg-control"],
      ["ring", "bg-ring"],
    ],
  },
  {
    name: "状态",
    colors: [
      ["success", "bg-success"],
      ["info", "bg-info"],
      ["warning", "bg-warning"],
      ["danger", "bg-danger"],
      ["success-soft", "bg-success-soft"],
      ["info-soft", "bg-info-soft"],
      ["warning-soft", "bg-warning-soft"],
      ["danger-soft", "bg-danger-soft"],
    ],
  },
] as const;

const textSizes = [
  ["display", "展示标题", "text-display font-semibold text-heading"],
  ["h1", "一级标题", "text-h1 font-semibold text-heading"],
  ["h2", "二级标题", "text-h2 font-semibold text-heading"],
  ["h3", "三级标题", "text-h3 font-semibold text-heading"],
  ["base", "正文，行高 1.75", "text-base"],
  ["sm", "辅助说明，不再更小", "text-sm text-muted"],
] as const;

const sections = [
  ["foundation", "设计变量"],
  ["brand", "Logo"],
  ["controls", "按钮与表单控件"],
  ["feedback", "反馈与弹层"],
  ["navigation", "导航与数据"],
  ["business", "业务组件"],
  ["form", "表单与异步状态"],
  ["layouts", "布局框架"],
] as const;

export default function DesignSystemPage() {
  return (
    <>
      <SkipLink />
      <header className="border-b border-border">
        <Container className="py-10">
          <Link href={routes.home} className="inline-flex min-h-11 items-center">
            <Logo className="h-9" />
          </Link>
          <h1 className="mt-6 text-h1">组件展示页</h1>
          <p className="mt-2 max-w-prose">
            全站视觉的唯一依据，后续页面只使用这里的组件和变量。悬停用鼠标查看，聚焦用 Tab
            键查看。生产环境无法访问本页。
          </p>
          <nav aria-label="本页目录" className="mt-4">
            <ul className="flex flex-wrap gap-x-6">
              {sections.map(([id, label]) => (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    className="inline-flex min-h-11 items-center text-link underline-offset-4 hover:underline"
                  >
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </Container>
      </header>
      <main id={MAIN_ID} tabIndex={-1} className="outline-none">
        <Block id="foundation">
          <Example title="颜色">
            {colorGroups.map((group) => (
              <div key={group.name} className="mb-6">
                <p className="text-sm text-muted">{group.name}</p>
                <ul className="mt-2 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-8">
                  {group.colors.map(([name, className]) => (
                    <li key={name} className="text-sm">
                      <div className={`h-14 rounded-control border border-border ${className}`} />
                      <p className="mt-1 text-heading">{name}</p>
                      <TokenValue name={`--color-${name}`} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Example>
          <Example title="字号">
            <ul className="grid gap-4">
              {textSizes.map(([name, label, className]) => (
                <li key={name}>
                  <p className="text-sm text-muted">
                    {name} <TokenValue name={`--text-${name}`} />
                  </p>
                  <p className={className}>{label}</p>
                </li>
              ))}
            </ul>
          </Example>
          <Example title="圆角、阴影与数字">
            <div className="flex flex-wrap items-end gap-6 text-sm">
              <div>
                <div className="size-20 rounded-control border border-control" />
                <p className="mt-2">控件 8</p>
              </div>
              <div>
                <div className="size-20 rounded-card border border-control" />
                <p className="mt-2">卡片 12</p>
              </div>
              <div>
                <div className="size-20 rounded-card bg-background shadow-overlay" />
                <p className="mt-2">浮层阴影</p>
              </div>
              <div className="text-right text-base text-heading tabular-nums">
                <p>1,111.11</p>
                <p>8,888.88</p>
                <p className="mt-2 text-sm text-body">等宽数字</p>
              </div>
            </div>
          </Example>
        </Block>

        <Block id="brand">
          <Example title="横版与图形">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex items-center gap-10 rounded-card border border-border p-8">
                <Logo className="h-10" />
                <Logo variant="mark" className="h-10" />
              </div>
              <div className="flex items-center gap-10 rounded-card bg-inverse p-8">
                <Logo variant="horizontalReversed" className="h-10" />
                <Logo variant="markReversed" className="h-10" />
              </div>
            </div>
          </Example>
        </Block>

        <Block id="controls">
          <Example title="按钮">
            <div className="flex flex-wrap gap-3">
              <Button>主按钮</Button>
              <Button variant="secondary">次按钮</Button>
              <Button variant="ghost">文字按钮</Button>
              <Button variant="danger">删除文件</Button>
              <Button disabled>禁用</Button>
              <Button loading>正在保存</Button>
            </div>
            <div className="surface-inverse mt-4 flex flex-wrap gap-3 rounded-card p-6">
              <Button variant="accent" size="large">
                深色背景主按钮
              </Button>
              <Button variant="inverse" size="large">
                深色背景次按钮
              </Button>
            </div>
          </Example>
          <Example title="输入框、文本域、下拉、日期">
            <div className="grid items-start gap-6 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="输入框，默认" hint="这里写填写说明">
                {(control) => <Input {...control} placeholder="例如：滨江路办公楼" />}
              </Field>
              <Field label="输入框，加载" loadingText="正在检查">
                {(control) => <Input {...control} defaultValue="name@example.com" readOnly />}
              </Field>
              <Field label="输入框，错误" error="请输入 11 位手机号">
                {(control) => <Input {...control} defaultValue="1380013" />}
              </Field>
              <Field label="输入框，禁用">
                {(control) => <Input {...control} disabled defaultValue="不可修改" />}
              </Field>
              <Field label="日期">{(control) => <DateInput {...control} />}</Field>
              <Field label="文本域">{(control) => <Textarea {...control} />}</Field>
              <SelectDemos />
            </div>
          </Example>
          <Example title="多选、单选、开关">
            <ChoiceDemos />
          </Example>
        </Block>

        <Block id="feedback">
          <Example title="提示条">
            <div className="grid gap-4 lg:grid-cols-2">
              <Alert tone="info" title="报价已更新">
                请查看第 2 版。
              </Alert>
              <Alert tone="success" title="文件已上传" />
              <Alert tone="warning" title="报价将在 3 天后过期" />
              <Alert tone="danger" title="文件没有上传成功">
                请检查网络后重新选择文件。
              </Alert>
            </div>
          </Example>
          <Example title="徽标与标签">
            <div className="mb-4 flex flex-wrap gap-3">
              <Badge>中性</Badge>
              <Badge tone="info">信息</Badge>
              <Badge tone="success">成功</Badge>
              <Badge tone="warning">提醒</Badge>
              <Badge tone="danger">危险</Badge>
            </div>
            <TagDemos />
          </Example>
          <Example title="对话框、抽屉、确认弹窗">
            <OverlayDemos />
          </Example>
        </Block>

        <Block id="navigation">
          <Example title="面包屑">
            <Breadcrumb items={[{ label: "首页", href: routes.home }, { label: "组件展示页" }]} />
          </Example>
          <Example title="标签页">
            <Tabs defaultValue="drawing">
              <TabsList aria-label="标签页示范">
                <TabsTrigger value="drawing">图纸</TabsTrigger>
                <TabsTrigger value="record">记录</TabsTrigger>
                <TabsTrigger value="disabled" disabled>
                  禁用
                </TabsTrigger>
              </TabsList>
              <TabsContent value="drawing">左右方向键切换标签。</TabsContent>
              <TabsContent value="record">这里显示操作记录。</TabsContent>
            </Tabs>
          </Example>
          <Example title="折叠面板">
            <Accordion
              headingLevel="h4"
              items={[
                { id: "a", title: "可展开的问题", content: "展开后显示答案。" },
                { id: "b", title: "禁用的问题", content: "不可展开。", disabled: true },
              ]}
            />
          </Example>
          <Example title="表格">
            <Table label="报价明细示范">
              <thead>
                <TableRow>
                  <TableHead>成果</TableHead>
                  <TableHead numeric>数量</TableHead>
                  <TableHead numeric>金额</TableHead>
                </TableRow>
              </thead>
              <tbody>
                <TableRow>
                  <TableCell>效果图</TableCell>
                  <TableCell numeric>4</TableCell>
                  <TableCell numeric>
                    <Money fen={1_200_000} />
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>灯具布置图</TableCell>
                  <TableCell numeric>12</TableCell>
                  <TableCell numeric>
                    <Money fen={985_050} />
                  </TableCell>
                </TableRow>
              </tbody>
            </Table>
          </Example>
          <Example title="分页">
            <Pagination
              page={5}
              pageCount={12}
              hrefFor={(page) => `${routes.designSystem}?page=${page}#navigation`}
            />
          </Example>
        </Block>

        <Block id="business">
          <Example title="日夜对比滑块">
            <DayNightCompare
              day={sampleImages.hotelDay}
              night={sampleImages.hotelNight}
              alt="滨水度假酒店"
              sizes="(min-width: 768px) 720px, 100vw"
              className="aspect-3/2 max-w-prose"
            />
          </Example>
          <Example title="作品卡片">
            <WorkCard
              href="#business"
              name="城市景观桥"
              category="桥梁"
              summary="投光表现拱肋结构，栏杆低位照明兼顾人行。"
              image={sampleImages.bridgeNight}
              sizes="(min-width: 640px) 384px, 100vw"
              className="max-w-sm"
            />
          </Example>
          <Example title="成果类型">
            <DeliverablePanel
              name="节点大样"
              summary="放大表达灯具如何固定、走线和防水。"
              includes={["固定件与尺寸", "防水与走线做法"]}
              image={{ ...sampleImages.drawingDetail, alt: "灯具安装节点大样图" }}
            />
          </Example>
          <Example title="图片查看器">
            <ViewerDemo
              items={[
                {
                  id: "detail",
                  title: "ZM-401 投光灯安装节点大样",
                  note: drawingNotice,
                  alt: "灯具安装节点大样图",
                  image: sampleImages.drawingDetail,
                },
                {
                  id: "night",
                  title: "临水主立面夜景",
                  alt: "滨水度假酒店夜景",
                  image: sampleImages.hotelNight,
                },
              ]}
            />
          </Example>
          <Example title="状态徽标">
            <div className="grid gap-4">
              <BadgeRow label="询单">
                {keysOf(inquiryWorkflow).map((state) => (
                  <StatusBadge key={state} kind="inquiry" state={state} />
                ))}
              </BadgeRow>
              <BadgeRow label="报价">
                {keysOf(quoteWorkflow).map((state) => (
                  <StatusBadge key={state} kind="quote" state={state} />
                ))}
              </BadgeRow>
              <BadgeRow label="项目">
                {keysOf(projectWorkflow).map((state) => (
                  <StatusBadge key={state} kind="project" state={state} />
                ))}
              </BadgeRow>
              <BadgeRow label="成果">
                {keysOf(deliverableWorkflow).map((state) => (
                  <StatusBadge key={state} kind="deliverable" state={state} />
                ))}
              </BadgeRow>
              <BadgeRow label="文件">
                {keysOf(fileWorkflow).map((state) => (
                  <StatusBadge key={state} kind="file" state={state} />
                ))}
              </BadgeRow>
            </div>
          </Example>
          <Example title="上传">
            <UploadPanelDemo />
          </Example>
          <Example title="流程时间线">
            <Timeline
              items={[
                { id: "1", title: "签约启动", state: "done", time: "2026-01-05" },
                { id: "2", title: "方案设计", state: "current", detail: "等待客户确认效果图" },
                { id: "3", title: "施工图", state: "upcoming" },
              ]}
            />
          </Example>
          <Example title="金额">
            <p className="flex flex-wrap gap-6">
              <Money fen={0} />
              <Money fen={1_234_567_89} />
              <Money fen={-5_005} />
            </p>
          </Example>
        </Block>

        <Block id="form">
          <Example title="表单提交">
            <FormDemo />
          </Example>
          <Example title="异步内容的四种表现">
            <AsyncStates />
          </Example>
        </Block>

        <Block id="layouts">
          <Example title="在完整页面中查看">
            <div className="flex flex-wrap gap-3">
              <Button asChild variant="secondary">
                <Link href={routes.home}>官网</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link href={previews.portal}>客户门户</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link href={previews.admin}>工作室后台</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link href={routes.designServices}>公共能力调试页</Link>
              </Button>
            </div>
          </Example>
        </Block>
      </main>
    </>
  );
}

function Block({ id, children }: { id: (typeof sections)[number][0]; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="border-b border-border py-12">
      <Container>
        <h2 id={`${id}-title`} className="text-h2">
          {sections.find(([key]) => key === id)?.[1]}
        </h2>
        {children}
      </Container>
    </section>
  );
}

function Example({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-8">
      <h3 className="mb-4 text-h3">{title}</h3>
      {children}
    </div>
  );
}

function BadgeRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-12 text-sm">{label}</span>
      {children}
    </div>
  );
}

function keysOf<T extends object>(value: T): Array<keyof T & string> {
  return Object.keys(value) as Array<keyof T & string>;
}
