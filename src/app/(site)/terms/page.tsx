import type { Metadata } from "next";
import { routes } from "@/config/routes";
import { site } from "@/config/site";
import { LegalPage } from "../_components/legal-page";

export const metadata: Metadata = {
  title: "用户协议",
  description: `使用${site.name}网站的约定：账号、您提交的资料、报价与合同、成果和作品图纸的使用。`,
  alternates: { canonical: routes.terms },
};

export default function TermsPage() {
  return <LegalPage title="用户协议" document="terms" />;
}
