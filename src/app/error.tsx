"use client";

import { ErrorNotice } from "@/components/error-notice";

export default function ErrorPage(props: { error: unknown; retry: () => void }) {
  return <ErrorNotice {...props} />;
}
