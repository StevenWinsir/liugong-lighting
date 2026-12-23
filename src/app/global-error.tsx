"use client";

import { ErrorNotice } from "@/components/error-notice";
import { site } from "@/config/site";
import "./globals.css";

/** 根布局本身出错时使用，需要自带 html 和 body。 */
export default function GlobalError(props: { error: unknown; retry: () => void }) {
  return (
    <html lang={site.locale}>
      <body className="font-sans antialiased">
        <ErrorNotice {...props} />
      </body>
    </html>
  );
}
