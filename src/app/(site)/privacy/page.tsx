import type { Metadata } from "next";
import { routes } from "@/config/routes";
import { site } from "@/config/site";
import { LegalPage } from "../_components/legal-page";

export const metadata: Metadata = {
  title: "隐私政策",
  description: `${site.name}收集哪些个人信息、用来做什么、保存多久，以及您怎样查询、更正和删除。`,
  alternates: { canonical: routes.privacy },
};

export default function PrivacyPage() {
  return <LegalPage title="隐私政策" document="privacyPolicy" />;
}
