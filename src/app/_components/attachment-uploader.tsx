"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { optionsOf } from "@/components/form/options";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { inquiryAttachmentTypes } from "@/config/business";
import type { UploadTarget } from "@/modules/file/client";
import { FileUploader } from "./file-uploader";

const options = optionsOf(inquiryAttachmentTypes);

/** 给一条询单上传附件：先选资料类别，再选文件。官网、客户门户和后台共用。 */
export function AttachmentUploader({ target }: { target: UploadTarget }) {
  const router = useRouter();
  const finished = useRef(0);
  const [category, setCategory] = useState(options[0]!.value);
  return (
    <div className="grid gap-4">
      <Field label="这批文件是" hint="先选类别再添加文件，不同类别分几次添加。" required>
        {(control) => (
          <Select
            {...control}
            value={category}
            onValueChange={setCategory}
            options={options}
            className="sm:max-w-xs"
          />
        )}
      </Field>
      <FileUploader
        scene="inquiryAttachment"
        target={target}
        category={category}
        onFinished={({ length }) => {
          // 登录后的页面上方有附件列表，传完就更新
          if (!target.permit && length > finished.current) router.refresh();
          finished.current = length;
        }}
      />
    </div>
  );
}
