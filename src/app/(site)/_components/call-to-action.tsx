import Image from "next/image";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { Phrase } from "@/components/phrase";
import { telHref } from "@/components/tel-href";
import { Button } from "@/components/ui/button";
import { businessDefaults } from "@/config/business";
import { routes } from "@/config/routes";
import { getCachedSiteSettings } from "../../_data/site-settings";

/** 每页末尾的行动区：提交需求、电话、微信。没有填写的联系方式不显示。 */
export async function CallToAction({
  title = "说说您的项目",
  label = "提交需求",
  href = routes.inquiry,
}: {
  title?: string;
  label?: string;
  href?: string;
}) {
  const { contact } = await getCachedSiteSettings();
  return (
    <section aria-labelledby="contact-title" className="surface-inverse py-16 md:py-20">
      <Container className="flex flex-col gap-10 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 id="contact-title" className="text-h1">
            <Phrase>{title}</Phrase>
          </h2>
          <p className="mt-3 max-w-prose">
            不需要先准备齐全部资料。提交后，我们会在 {businessDefaults.responseCommitment}。
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild variant="accent" size="large">
              <Link href={href}>{label}</Link>
            </Button>
            {contact.phone ? (
              <Button asChild variant="inverse" size="large">
                <a href={telHref(contact.phone)} className="tabular-nums">
                  电话 {contact.phone}
                </a>
              </Button>
            ) : null}
          </div>
        </div>
        {contact.wechatQrUrl ? <WechatQr url={contact.wechatQrUrl} /> : null}
      </Container>
    </section>
  );
}

export function WechatQr({ url }: { url: string }) {
  return (
    <figure className="w-40 shrink-0">
      <Image
        src={url}
        alt="微信二维码"
        width={160}
        height={160}
        unoptimized
        className="rounded-control bg-background p-2"
      />
      <figcaption className="mt-2 text-center text-sm">微信扫码咨询</figcaption>
    </figure>
  );
}
