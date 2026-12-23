import Link from "next/link";
import { legalNavigation, siteNavigation } from "@/config/navigation";
import { routes } from "@/config/routes";
import { filingLinks, site } from "@/config/site";
import type { SiteSettings } from "@/config/site-settings";
import { Logo } from "../brand/logo";
import { telHref } from "../tel-href";
import { Container } from "./container";

const linkStyles =
  "inline-flex min-h-11 items-center underline-offset-4 hover:text-on-inverse hover:underline";

/** 官网页脚。电话、地址、备案号为空时整项不显示，不留占位符（handoff 8.2）。 */
export function SiteFooter({ contact, compliance }: Pick<SiteSettings, "contact" | "compliance">) {
  const filings = [
    { label: compliance.icpNumber, href: filingLinks.icp },
    { label: compliance.policeNumber, href: filingLinks.police },
  ].filter((item) => item.label);

  return (
    <footer className="surface-inverse border-t border-inverse-border">
      <Container className="py-12">
        <div className="flex flex-col gap-8 md:flex-row md:justify-between">
          <div>
            <Link href={routes.home} className="inline-flex min-h-11 items-center">
              <Logo variant="horizontalReversed" className="h-9" />
            </Link>
            {contact.phone ? (
              <p className="mt-2">
                电话：
                <a href={telHref(contact.phone)} className={linkStyles}>
                  {contact.phone}
                </a>
              </p>
            ) : null}
            {contact.address ? <p className="mt-2 max-w-prose">{contact.address}</p> : null}
          </div>
          <nav aria-label="页脚导航">
            <ul className="grid grid-cols-2 gap-x-10 sm:flex sm:gap-x-8">
              {siteNavigation.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className={linkStyles}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="mt-8 flex flex-col gap-x-6 border-t border-inverse-border pt-4 text-sm sm:flex-row sm:flex-wrap sm:items-center">
          <p className="py-2 sm:mr-auto">© {site.copyrightHolder}</p>
          <ul className="flex flex-wrap gap-x-6">
            {legalNavigation.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={linkStyles}>
                  {item.label}
                </Link>
              </li>
            ))}
            {filings.map((item) => (
              <li key={item.href}>
                <a href={item.href} target="_blank" rel="noreferrer" className={linkStyles}>
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </footer>
  );
}
