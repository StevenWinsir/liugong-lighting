import type { Metadata } from "next";
import { getAppBaseUrl } from "@/config/env";
import { site } from "@/config/site";
import { inter } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: getAppBaseUrl(),
  title: { default: site.defaultTitle, template: site.titleTemplate },
  description: site.description,
  openGraph: { type: "website", siteName: site.name, locale: "zh_CN" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang={site.locale} className={inter.variable}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
