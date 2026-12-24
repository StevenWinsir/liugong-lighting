import Link from "next/link";
import { DownloadLink } from "@/components/business/download-link";
import { formatFen } from "@/components/business/format-fen";
import { StatusBadge } from "@/components/business/status-badge";
import { Money } from "@/components/business/money";
import { Button } from "@/components/ui/button";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { fileHref } from "@/config/routes";
import { compareQuotes, type ComparableQuote, type QuoteStatus } from "@/modules/quote";

/** 与上一版相比改了什么（R7-02）。 */
export function QuoteChanges({
  before,
  after,
}: {
  before: ComparableQuote & { versionNumber: number };
  after: ComparableQuote;
}) {
  const changes = compareQuotes(before, after, formatFen);
  if (changes.length === 0) return <p>内容与第 {before.versionNumber} 版相同。</p>;
  return (
    <Table label={`与第 ${before.versionNumber} 版的不同`}>
      <thead>
        <TableRow>
          <TableHead>内容</TableHead>
          <TableHead>第 {before.versionNumber} 版</TableHead>
          <TableHead>这一版</TableHead>
        </TableRow>
      </thead>
      <tbody>
        {changes.map(({ label, before: from, after: to }, index) => (
          <TableRow key={index} className="align-top">
            <TableCell className="min-w-28 font-medium whitespace-normal text-heading">
              {label}
            </TableCell>
            <TableCell className="min-w-44 whitespace-pre-line">{from ?? "没有"}</TableCell>
            <TableCell className="min-w-44 whitespace-pre-line text-heading">
              {to ?? "已去掉"}
            </TableCell>
          </TableRow>
        ))}
      </tbody>
    </Table>
  );
}

/** 同一份报价的各个版本。 */
export function QuoteVersions({
  current,
  versions,
  hrefFor,
}: {
  /** 正在看的那一版 */
  current: string | null;
  versions: ReadonlyArray<{ id: string; versionNumber: number; status: QuoteStatus; total: number }>;
  hrefFor: (id: string) => string;
}) {
  return (
    <ul aria-label="报价版本" className="-my-2 divide-y divide-border">
      {versions.map(({ id, versionNumber, status, total }) => (
        <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
          <Link
            href={hrefFor(id)}
            aria-current={id === current ? "page" : undefined}
            className="inline-flex min-h-11 items-center font-medium text-link underline underline-offset-4 aria-[current]:text-heading aria-[current]:no-underline"
          >
            第 {versionNumber} 版{id === current ? "（正在看）" : ""}
          </Link>
          <StatusBadge kind="quote" state={status} />
          <Money fen={total} className="ml-auto text-sm" />
        </li>
      ))}
    </ul>
  );
}

/** 报价单 PDF。发送后由后台生成，通常几秒钟。 */
export function QuotePdfLinks({ fileId, name }: { fileId: string | null; name: string }) {
  if (!fileId) return <p>PDF 正在生成，通常不到一分钟，稍后刷新页面就能看到。</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild variant="secondary">
        <a href={fileHref.preview(fileId)} target="_blank" rel="noopener">
          打开 PDF
          <span className="sr-only">（新窗口）</span>
        </a>
      </Button>
      <DownloadLink href={fileHref.download(fileId)} name={name}>
        下载 PDF
      </DownloadLink>
    </div>
  );
}
