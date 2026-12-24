import { notFound } from "next/navigation";
import { adminNavigation } from "@/config/navigation";
import { routes } from "@/config/routes";
import { PendingSection } from "../../_components/pending-section";
import { requireStaff } from "../../_data/session";

export default async function AdminSection({ params }: PageProps<"/admin/[...section]">) {
  const path = `${routes.admin}/${(await params).section.join("/")}`;
  const item = adminNavigation.find(({ href }) => href === path);
  await requireStaff(item?.ability);
  if (!item) notFound();
  return <PendingSection title={item.label} />;
}
