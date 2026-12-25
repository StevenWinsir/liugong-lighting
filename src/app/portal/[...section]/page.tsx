import { notFound } from "next/navigation";
import { requireCustomer } from "../../_data/session";

/** 门户里不存在的地址。 */
export default async function UnknownPortalPage() {
  await requireCustomer();
  notFound();
}
