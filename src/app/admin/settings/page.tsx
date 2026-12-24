import type { Metadata } from "next";
import { getManagedSettings } from "@/modules/content";
import { listMembers } from "@/modules/identity";
import { Panel } from "../../_components/panel";
import { requireStaff } from "../../_data/session";
import { SettingForm } from "./setting-form";
import { ContactForm, FeaturesForm, NotificationForm } from "./special-forms";

export const metadata: Metadata = { title: "设置" };

const formatHint = "空一行分段；一行以“## ”开头是小标题，以“- ”开头是列表。";

/** 站点设置（R6-10）。每一块单独保存，保存后官网立即更新。 */
export default async function SettingsPage() {
  const actor = await requireStaff("content.manage");
  const [{ settings, revisions }, members] = await Promise.all([
    getManagedSettings(actor),
    listMembers(actor),
  ]);
  const { contact, compliance, home, works, about, legal, notification, features } = settings;
  return (
    <>
      <h1 className="text-h1">设置</h1>
      <p className="mt-2">每一块单独保存，保存后官网立即更新。</p>
      <div className="mt-6 grid max-w-3xl grid-cols-1 gap-6">
        <Panel title="联系方式">
          <ContactForm
            revision={revisions.contact}
            wechatQrUrl={contact.wechatQrUrl}
            fields={[
              { key: "phone", label: "电话", hint: "不填时官网不显示电话。", value: contact.phone },
              { key: "address", label: "地址", value: contact.address },
            ]}
          />
        </Panel>
        <Panel title="首页文案">
          <SettingForm
            group="home"
            revision={revisions.home}
            fields={[
              { key: "headline", label: "大标题", required: true, value: home.headline },
              { key: "subheadline", label: "副标题", required: true, value: home.subheadline },
            ]}
          />
        </Panel>
        <Panel title="通知接收人">
          <NotificationForm
            revision={revisions.notification}
            selected={notification.recipientEmails}
            members={members
              .filter(({ disabled }) => !disabled)
              .map(({ email, name }) => ({ value: email, label: `${name}（${email}）` }))}
          />
        </Panel>
        <Panel title="功能开关">
          <FeaturesForm
            revision={revisions.features}
            inquiryRequiresVerifiedEmail={features.inquiryRequiresVerifiedEmail}
          />
        </Panel>
        <Panel title="作品说明">
          <SettingForm
            group="works"
            revision={revisions.works}
            fields={[
              {
                key: "statement",
                label: "标准文本",
                hint: "客服在询单页点“发送作品说明”时，发给客户的就是这段文字。",
                kind: "long",
                value: works.statement,
              },
            ]}
          />
        </Panel>
        <Panel title="关于我们">
          <SettingForm
            group="about"
            revision={revisions.about}
            fields={[
              {
                key: "introduction",
                label: "正文",
                hint: formatHint,
                required: true,
                kind: "long",
                value: about.introduction,
              },
            ]}
          />
        </Panel>
        <Panel title="备案号">
          <SettingForm
            group="compliance"
            revision={revisions.compliance}
            fields={[
              {
                key: "icpNumber",
                label: "ICP 备案号",
                hint: "例如 浙ICP备2027000000号-1，显示在页脚。",
                value: compliance.icpNumber,
              },
              { key: "policeNumber", label: "公安联网备案号", value: compliance.policeNumber },
            ]}
          />
        </Panel>
        <Panel title="隐私政策与用户协议">
          <SettingForm
            group="legal"
            revision={revisions.legal}
            fields={[
              {
                key: "effectiveDate",
                label: "生效日期",
                hint: "定稿后填写。没有填写时，页面会注明是草稿。",
                kind: "date",
                value: legal.effectiveDate,
              },
              {
                key: "privacyPolicy",
                label: "隐私政策",
                hint: formatHint,
                required: true,
                kind: "long",
                value: legal.privacyPolicy,
              },
              {
                key: "terms",
                label: "用户协议",
                hint: formatHint,
                required: true,
                kind: "long",
                value: legal.terms,
              },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
