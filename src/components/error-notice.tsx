"use client";

import { messages } from "@/config/messages";

/** 只显示追踪编号，不显示技术细节。编号对应服务端日志中的 digest。 */
export function ErrorNotice({ error, retry }: { error: unknown; retry: () => void }) {
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String(error.digest)
      : undefined;
  return (
    <main className="mx-auto max-w-3xl px-6 py-24" role="alert">
      <h1 className="text-3xl font-semibold">{messages.errorTitle}</h1>
      <p className="mt-4">{messages.unexpectedError}</p>
      {digest ? (
        <p className="mt-2">
          {messages.trackingIdHint}
          <code>{digest}</code>
        </p>
      ) : null}
      <button className="mt-8 min-h-11 underline" type="button" onClick={() => retry()}>
        {messages.retry}
      </button>
    </main>
  );
}
