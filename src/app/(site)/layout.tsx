import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { MAIN_ID, SkipLink } from "@/components/layout/skip-link";
import { getCachedSiteSettings } from "../_data/site-settings";

export default async function SiteLayout({ children }: LayoutProps<"/">) {
  const { contact, compliance } = await getCachedSiteSettings();
  return (
    <>
      <SkipLink />
      <SiteHeader />
      <main id={MAIN_ID} tabIndex={-1} className="outline-none">
        {children}
      </main>
      <SiteFooter contact={contact} compliance={compliance} />
    </>
  );
}
