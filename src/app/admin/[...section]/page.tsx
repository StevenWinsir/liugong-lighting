import { notFound } from "next/navigation";
import { requireStaff } from "../../_data/session";

/** 后台里不存在的地址。先确认登录，外人看不出哪些地址存在。 */
export default async function UnknownAdminPage() {
  await requireStaff();
  notFound();
}
