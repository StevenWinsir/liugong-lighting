"use client";

import { useState } from "react";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { inquiryAttachmentTypes } from "@/config/business";
import type { UploadTarget } from "@/modules/file/client";
import { FileUploader } from "./file-uploader";

const options = Object.entries(inquiryAttachmentTypes).map(([value, label]) => ({ value, label }));

/** 给一条询单上传附件：先选资料类别，再选文件。官网、客户门户和后台共用。 */
export function AttachmentUploader({
  target,
  onFinished,
}: {
  target: UploadTarget;
  onFinished?: (fileIds: string[]) => void;
}) {
  const [category, setCategory] = useState(options[0]!.value);
  return (
    <div className="grid gap-4">
      <Field label="这批文件是" hint="选好类别再添加文件；不同类别可以分几次添加。" required>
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
        onFinished={onFinished}
      />
    </div>
  );
}
