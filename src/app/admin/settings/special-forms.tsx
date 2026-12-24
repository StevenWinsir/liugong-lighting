"use client";

import Image from "next/image";
import { useState } from "react";
import { CheckboxGroup } from "@/components/form/checkbox-group";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { fileHref } from "@/config/routes";
import { FileUploader } from "../../_components/file-uploader";
import { SettingForm, type SettingField } from "./setting-form";

/** 联系方式，含微信二维码图片 */
export function ContactForm({
  revision,
  fields,
  wechatQrUrl,
}: {
  revision: string;
  fields: readonly SettingField[];
  wechatQrUrl: string;
}) {
  const [image, setImage] = useState("keep");
  const shown =
    image === "remove" ? "" : image === "keep" ? wechatQrUrl : fileHref.thumbnail(image);
  return (
    <SettingForm group="contact" revision={revision} fields={fields} extra={{ wechatImage: image }}>
      <div>
        <p className="font-medium text-heading">
          微信二维码<span className="font-normal text-muted">（选填）</span>
        </p>
        <p className="mt-1 mb-3 text-sm">从微信里保存的二维码图片，上传后点“保存”才会生效。</p>
        {shown ? (
          <div className="mb-4 flex items-end gap-3">
            <Image
              src={shown}
              alt="微信二维码"
              width={128}
              height={128}
              unoptimized
              className="rounded-control border border-border"
            />
            <Button
              variant="ghost"
              className="px-3 text-sm text-danger"
              onClick={() => setImage("remove")}
            >
              移除<span className="sr-only">微信二维码</span>
            </Button>
          </div>
        ) : null}
        <FileUploader
          scene="workAsset"
          onFinished={(fileIds) => {
            const latest = fileIds.at(-1);
            if (latest) setImage(latest);
          }}
        />
      </div>
    </SettingForm>
  );
}

/** 接收新询单站内通知的人 */
export function NotificationForm({
  revision,
  members,
  selected,
}: {
  revision: string;
  members: readonly { value: string; label: string }[];
  selected: readonly string[];
}) {
  // 已停用或改了邮箱的人不再列出，保存时自然去掉
  const [emails, setEmails] = useState(() =>
    selected.filter((email) => members.some(({ value }) => value === email)),
  );
  return (
    <SettingForm group="notification" revision={revision} extra={{ recipientEmails: emails }}>
      <Field
        label="新询单通知给谁"
        hint="一个都不选时，通知全部管理员。企业微信群不受影响，始终会收到。"
        group
      >
        {(control) => (
          <CheckboxGroup
            {...control}
            options={members}
            value={emails}
            onValueChange={setEmails}
          />
        )}
      </Field>
    </SettingForm>
  );
}

export function FeaturesForm({
  revision,
  inquiryRequiresVerifiedEmail,
}: {
  revision: string;
  inquiryRequiresVerifiedEmail: boolean;
}) {
  const [required, setRequired] = useState(inquiryRequiresVerifiedEmail);
  return (
    <SettingForm
      group="features"
      revision={revision}
      extra={{ inquiryRequiresVerifiedEmail: required }}
    >
      <div>
        <Switch
          label="提交需求须先验证邮箱"
          checked={required}
          onCheckedChange={setRequired}
        />
        <p className="text-sm">平时关闭。遇到大量垃圾提交时打开，客户要先输入邮件验证码才能提交。</p>
      </div>
    </SettingForm>
  );
}
