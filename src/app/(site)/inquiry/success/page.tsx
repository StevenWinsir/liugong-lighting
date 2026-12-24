import type { Metadata } from "next";
import Link from "next/link";
import { DateTime } from "@/components/business/date-time";
import { Container } from "@/components/layout/container";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { businessDefaults } from "@/config/business";
import { loginHref, portalInquiryHref, routes } from "@/config/routes";
import { isOpen, readPermit } from "@/modules/inquiry";
import { AttachmentUploader } from "../../../_components/attachment-uploader";
import { getCurrentActor } from "../../../_data/session";
import { readPermitCookie } from "../../../_data/upload-permit";
import { PageHeading } from "../../_components/page-heading";

export const instant = false;

export const metadata: Metadata = { title: "需求已提交", robots: { index: false } };

const parents = [{ label: "提交需求", href: routes.inquiry }];

/**
 * 提交后的页面（R6-03、R6-05）。询单已经保存，附件在这里补传。
 * 凭 Cookie 里的许可打开，关掉浏览器后 24 小时内回来还能继续。
 */
export default async function InquirySuccessPage() {
  const [inquiry, actor] = await Promise.all([
    readPermitCookie().then(readPermit),
    getCurrentActor(),
  ]);
  if (!inquiry) {
    return (
      <>
        <PageHeading
          title="查看已提交的需求"
          intro="这个页面在提交后 24 小时内可以打开。需求已经保存，用提交时填写的邮箱登录，就能查看进度和补传资料。"
          parents={parents}
        />
        <Container className="flex flex-wrap gap-3 pt-8 pb-16 md:pb-24">
          <Button asChild>
            <Link href={routes.portalInquiries}>登录查看</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href={routes.inquiry}>提交新的需求</Link>
          </Button>
        </Container>
      </>
    );
  }
  const { inquiryId, number, status, expiresAt, attachmentCount } = inquiry;
  const detail = portalInquiryHref(inquiryId);
  return (
    <>
      <PageHeading title="需求已提交" parents={parents} />
      <Container className="grid max-w-4xl gap-10 pt-6 pb-16 md:pb-24">
        <dl className="grid gap-x-10 gap-y-4 border-y border-border py-5 sm:grid-cols-2">
          <div>
            <dt className="text-sm">询单编号</dt>
            <dd className="mt-1 text-h3 tabular-nums text-heading">{number}</dd>
          </div>
          <div>
            <dt className="text-sm">预计答复</dt>
            <dd className="mt-1 text-h3 text-heading">{businessDefaults.responseCommitment}</dd>
          </div>
        </dl>

        <section aria-labelledby="attachments-title">
          <h2 id="attachments-title" className="text-h2">
            有图纸或照片吗？
          </h2>
          {isOpen(status) ? (
            <>
              <p className="mt-2 mb-5 max-w-prose">
                有立面图、平面图或现场照片，报价会更准。没有也没关系，不影响我们联系您。
              </p>
              {attachmentCount > 0 ? (
                <Alert tone="success" title={`已收到 ${attachmentCount} 个文件`} className="mb-5">
                  可以继续添加。
                </Alert>
              ) : null}
              <AttachmentUploader target={{ inquiryId, permit: true }} />
              <p className="mt-4 text-sm">
                这个页面在 <DateTime value={expiresAt} /> 前可以随时回来继续上传，之后请登录上传。
              </p>
            </>
          ) : (
            <p className="mt-2">这份需求已经处理完毕，不再接收新的资料。</p>
          )}
        </section>

        <section aria-labelledby="next-title">
          <h2 id="next-title" className="text-h2">
            接下来
          </h2>
          <ol className="mt-4 grid list-decimal gap-2 pl-5 text-heading">
            <li>回执邮件会发到您填写的邮箱，没收到请查看垃圾箱。</li>
            <li>我们查看需求后打电话给您，确认范围和要求。</li>
            <li>确认后给出分项报价，您再决定是否合作。</li>
          </ol>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild variant="secondary">
              <Link href={actor?.role === "customer" ? detail : loginHref(routes.login, detail)}>
                {actor?.role === "customer" ? "查看进度" : "用邮箱登录查看进度"}
              </Link>
            </Button>
            <Button asChild variant="ghost">
              <Link href={routes.works}>看看作品</Link>
            </Button>
          </div>
        </section>
      </Container>
    </>
  );
}
