"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { uploadScenes, type UploadScene } from "@/config/upload";
import { FileUploader } from "../../_components/file-uploader";
import { sendTestAlertAction, sendTestNotificationAction } from "./actions";

export function ServiceDemo({
  scenes,
  inboxHref,
}: {
  scenes: readonly UploadScene[];
  inboxHref: string;
}) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState("");
  const send = (action: typeof sendTestAlertAction, done: string) =>
    startTransition(async () => {
      const result = await action();
      setNotice(result.ok ? done : result.message);
    });
  return (
    <>
      {scenes.map((scene) => (
        <section key={scene} aria-labelledby={scene} className="mt-8">
          <h2 id={scene} className="mb-4 text-h3">
            上传{uploadScenes[scene].label}
          </h2>
          <FileUploader scene={scene} />
        </section>
      ))}
      <section aria-labelledby="notify" className="mt-8">
        <h2 id="notify" className="mb-4 text-h3">
          通知
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            loading={pending}
            onClick={() => send(sendTestNotificationAction, "已提交，站内和邮件各一份。")}
          >
            给自己发一条通知
          </Button>
          <Button
            variant="secondary"
            loading={pending}
            onClick={() => send(sendTestAlertAction, "已提交，会发到企业微信运维群。")}
          >
            发一条测试告警
          </Button>
          <Link href={inboxHref} className="text-link underline">
            查看站内通知
          </Link>
          <span role="status">{notice}</span>
        </div>
      </section>
    </>
  );
}
