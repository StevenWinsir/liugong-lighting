import { site } from "@/config/site";
import { getCachedSiteSettings } from "../_data/site-settings";

/** R1 只验证“数据库、缓存、页面”这条链路，正式首页在 R2 设计、R5 实现。 */
export default async function HomePage() {
  const { home } = await getCachedSiteSettings();
  return (
    <main className="mx-auto max-w-3xl px-6 py-24">
      <p>{site.name}</p>
      <h1 className="mt-4 text-4xl font-semibold">{home.headline}</h1>
      <p className="mt-6">{home.subheadline}</p>
    </main>
  );
}
