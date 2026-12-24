"use client";

import Link from "next/link";
import { FormFailure } from "@/components/form/form-failure";
import { useSave } from "@/components/form/use-save";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { adminWorkPreviewHref, workHref } from "@/config/routes";
import { setWorkPublishedAction } from "../../actions";

/** 发布状态和还差的条件。发布时服务端会重新核对一次。 */
export function PublishPanel({
  workId,
  version,
  slug,
  isPublished,
  problems,
}: {
  workId: string;
  version: number;
  slug: string;
  isPublished: boolean;
  problems: readonly string[];
}) {
  const { failure, save, buttonProps } = useSave(setWorkPublishedAction);
  const publish = (value: boolean) => save({ workId, version, publish: value });
  const reasons = (
    <ul className="grid list-disc gap-1 pl-5">
      {problems.map((problem) => (
        <li key={problem}>{problem}</li>
      ))}
    </ul>
  );
  return (
    <div className="grid gap-4">
      {isPublished && problems.length > 0 ? (
        <Alert tone="danger" title="已停止公开，官网上看不到">
          {reasons}
        </Alert>
      ) : isPublished ? (
        <Alert tone="success" title="已发布，官网上可以看到" />
      ) : problems.length > 0 ? (
        <Alert tone="warning" title="还不能发布">
          {reasons}
        </Alert>
      ) : (
        <Alert title="已符合发布条件，还没有发布" />
      )}
      <FormFailure failure={failure} />
      <div className="flex flex-wrap gap-3">
        {isPublished ? (
          <Button variant="secondary" {...buttonProps} onClick={() => publish(false)}>
            从官网撤下
          </Button>
        ) : (
          <Button {...buttonProps} onClick={() => publish(true)}>
            发布到官网
          </Button>
        )}
        <Button asChild variant="secondary">
          <Link href={adminWorkPreviewHref(workId)}>预览</Link>
        </Button>
        {isPublished && problems.length === 0 ? (
          <Button asChild variant="ghost">
            <a href={workHref(slug)} target="_blank" rel="noopener">
              在官网查看<span className="sr-only">（在新窗口打开）</span>
            </a>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
