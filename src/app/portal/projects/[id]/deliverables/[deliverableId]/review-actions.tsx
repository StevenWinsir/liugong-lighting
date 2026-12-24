"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { approvalSchema, changeRequestSchema } from "@/modules/project/client";
import { CommentsField } from "../../../../../_components/comments-field";
import { FormDialog } from "../../../../../_components/form-dialog";
import { approveAction, requestChangesAction } from "../../../actions";

type Target = { deliverableId: string; versionId: string; versionNumber: number };

export function ApproveVersion({ deliverableId, versionId, versionNumber }: Target) {
  return (
    <FormDialog
      trigger={<Button>确认这一版</Button>}
      title={`确认第 ${versionNumber} 版`}
      description="确认后这一版定稿，对应的正式版文件不再更换。之后还要修改，需要与我们联系。"
      schema={approvalSchema}
      action={approveAction}
      extra={{ deliverableId, versionId }}
      submitLabel="确认"
    />
  );
}

export function RequestChanges({
  deliverableId,
  versionId,
  versionNumber,
  remaining,
}: Target & { remaining: number }) {
  // 关掉弹窗回去看图时，写好的意见还在
  const [comments, setComments] = useState([""]);
  return (
    <FormDialog
      trigger={<Button variant="secondary">提出修改意见</Button>}
      title={`对第 ${versionNumber} 版提出修改`}
      description={`提交后算用掉一次修改，还剩 ${remaining} 次。请把意见一次写全。`}
      schema={changeRequestSchema}
      action={requestChangesAction}
      extra={{ deliverableId, versionId, comments }}
      submitLabel="提交意见"
    >
      {(errors) => (
        <CommentsField value={comments} onChange={setComments} error={errors.comments} />
      )}
    </FormDialog>
  );
}
