"use client";

import { messages } from "@/config/messages";
import { Logo } from "./brand/logo";
import { Button } from "./ui/button";

/** 只显示追踪编号，不显示技术细节。编号对应服务端日志中的 digest。 */
export function ErrorNotice({ error, retry }: { error: unknown; retry: () => void }) {
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String(error.digest)
      : undefined;
  return (
    <main className="mx-auto max-w-prose px-4 py-24 sm:px-6" role="alert">
      <Logo className="h-9" />
      <h1 className="mt-12 text-h1">{messages.errorTitle}</h1>
      <p className="mt-4">{messages.unexpectedError}</p>
      {digest ? (
        <p className="mt-2 text-sm">
          {messages.trackingIdHint}
          <code className="font-mono text-heading">{digest}</code>
        </p>
      ) : null}
      <Button className="mt-8" onClick={() => retry()}>
        {messages.retry}
      </Button>
    </main>
  );
}
