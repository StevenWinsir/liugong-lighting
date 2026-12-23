import type { Metadata } from "next";
import { site } from "@/config/site";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: site.defaultTitle, template: site.titleTemplate },
  description: site.description,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang={site.locale}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
