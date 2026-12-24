import { cn } from "@/components/cn";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { MAIN_ID, SkipLink } from "@/components/layout/skip-link";
import { buttonVariants } from "@/components/ui/button";
import { AccountLink } from "../_components/account-link";
import { getCachedSiteSettings } from "../_data/site-settings";

export default async function SiteLayout({ children }: LayoutProps<"/">) {
  const { contact, compliance } = await getCachedSiteSettings();
  return (
    <>
      <SkipLink />
      <SiteHeader
        account={
          <AccountLink
            className={cn(buttonVariants({ variant: "ghost" }), "hidden px-3 md:inline-flex lg:px-4")}
          />
        }
        menuAccount={<AccountLink className="flex min-h-14 items-center text-heading" />}
      />
      <main id={MAIN_ID} tabIndex={-1} className="outline-none">
        {children}
      </main>
      <SiteFooter contact={contact} compliance={compliance} />
    </>
  );
}
