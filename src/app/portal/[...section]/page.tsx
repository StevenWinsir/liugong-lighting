import { notFound } from "next/navigation";
import { portalNavigation } from "@/config/navigation";
import { routes } from "@/config/routes";
import { PendingSection } from "../../_components/pending-section";
import { requireCustomer } from "../../_data/session";

export default async function PortalSection({ params }: PageProps<"/portal/[...section]">) {
  await requireCustomer();
  const path = `${routes.portal}/${(await params).section.join("/")}`;
  const item = portalNavigation.find(({ href }) => href === path);
  if (!item) notFound();
  return <PendingSection title={item.label} />;
}
