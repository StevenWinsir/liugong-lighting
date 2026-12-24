"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ConfirmDialog } from "@/components/business/confirm-dialog";
import { orThrow } from "@/components/form/action-result";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Button } from "@/components/ui/button";
import { RadioGroup } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { uploadPolicy } from "@/config/upload";
import { adminProjectHref } from "@/config/routes";
import {
  commentResolutionSchema,
  offlineReviewSchema,
  reopenSchema,
  revisionGrantSchema,
  sceneOf,
  submissionSchema,
  type FileKind,
} from "@/modules/project/client";
import { CommentsField } from "../../../../../_components/comments-field";
import { FileUploader } from "../../../../../_components/file-uploader";
import { FormDialog } from "../../../../../_components/form-dialog";
import { OfflineDialog } from "../../../../../_components/offline-dialog";
import {
  deleteDeliverableAction,
  grantRevisionsAction,
  offlineReviewAction,
  removeDeliverableFileAction,
  reopenDeliverableAction,
  resolveCommentAction,
  submitDeliverableAction,
} from "../../../actions";

/** 上传预览版或正式版，直接归到正在准备的版本。 */
export function DeliverableUploader({
  deliverableId,
  kind,
}: {
  deliverableId: string;
  kind: FileKind;
}) {
  const router = useRouter();
  const finished = useRef(0);
  return (
    <FileUploader
      scene={sceneOf[kind]}
      target={{ deliverableId, kind }}
      onFinished={({ length }) => {
        // 上方有文件列表，传完就更新
        if (length > finished.current) router.refresh();
        finished.current = length;
      }}
    />
  );
}

export function RemoveFile({
  deliverableId,
  fileId,
  name,
}: {
  deliverableId: string;
  fileId: string;
  name: string;
}) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" className="px-3 text-sm text-danger">
          移除<span className="sr-only">：{name}</span>
        </Button>
      }
      title={`移除“${name}”？`}
      consequence={`这个文件不会再提交给客户，${uploadPolicy.deletedFileRetentionDays} 天后彻底清除。`}
      actionLabel="移除文件"
      onConfirm={() => orThrow(removeDeliverableFileAction({ deliverableId, fileId }))}
    />
  );
}

export function SubmitForReview({ deliverableId }: { deliverableId: string }) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: submissionSchema,
    action: submitDeliverableAction,
    extra: () => ({ deliverableId }),
  });
  return (
    <form {...formProps} className="grid gap-4">
      <Field
        label="版本说明"
        hint="这一版做了什么、改了什么。客户会看到。"
        error={errors.note}
        required
      >
        {(control) => <Textarea {...control} name="note" maxLength={1000} />}
      </Field>
      <FormFailure failure={failure} />
      <Button {...submitProps} className="justify-self-start">
        提交给客户审核
      </Button>
      <p className="text-sm">提交后这一版的文件锁定，不能增减或更换。</p>
    </form>
  );
}

/** 写明一条意见怎么处理的，客户能看到。提交新版本之前可以改。 */
export function ResolveComment({
  commentId,
  content,
  resolution,
}: {
  commentId: string;
  content: string;
  resolution: string | null;
}) {
  return (
    <FormDialog
      trigger={
        <Button variant="secondary" className="px-3 text-sm">
          {resolution ? "修改处理说明" : "写处理说明"}
          <span className="sr-only">：{content}</span>
        </Button>
      }
      title="这条意见怎么处理的"
      description={content}
      schema={commentResolutionSchema}
      action={resolveCommentAction}
      extra={{ commentId }}
      submitLabel="保存"
    >
      {(errors) => (
        <Field label="处理说明" hint="客户会看到。" error={errors.resolution} required>
          {(control) => (
            <Textarea
              {...control}
              name="resolution"
              defaultValue={resolution ?? ""}
              maxLength={1000}
            />
          )}
        </Field>
      )}
    </FormDialog>
  );
}

export function GrantRevisions({ deliverableId }: { deliverableId: string }) {
  return (
    <FormDialog
      trigger={<Button variant="secondary">增加修改次数</Button>}
      title="增加修改次数"
      description="约定的次数用完后，写明理由可以再放行几次。会留下记录。"
      schema={revisionGrantSchema}
      action={grantRevisionsAction}
      extra={{ deliverableId }}
      submitLabel="增加"
    >
      {(errors) => (
        <>
          <Field label="增加几次" error={errors.count} required>
            {(control) => (
              <Input {...control} name="count" defaultValue="1" inputMode="numeric" />
            )}
          </Field>
          <Field label="理由" hint="只有工作室能看到。" error={errors.reason} required>
            {(control) => <Textarea {...control} name="reason" maxLength={500} />}
          </Field>
        </>
      )}
    </FormDialog>
  );
}

export function ReopenDeliverable({ deliverableId }: { deliverableId: string }) {
  return (
    <FormDialog
      trigger={<Button variant="secondary">重新打开</Button>}
      title="重新打开已确认的成果"
      description="转为需修改，之后可以上传新版本再让客户审核。原来的确认记录和文件不变，不扣修改次数。"
      schema={reopenSchema}
      action={reopenDeliverableAction}
      extra={{ deliverableId }}
      submitLabel="重新打开"
    >
      {(errors) => (
        <Field label="原因" hint="只有工作室能看到。" error={errors.reason} required>
          {(control) => <Textarea {...control} name="reason" maxLength={500} />}
        </Field>
      )}
    </FormDialog>
  );
}

/** 登记客户在线下给出的审核结论，规则与客户本人操作相同。 */
export function OfflineReview({
  deliverableId,
  versionId,
}: {
  deliverableId: string;
  versionId: string;
}) {
  const [conclusion, setConclusion] = useState("");
  const [comments, setComments] = useState([""]);
  return (
    <OfflineDialog
      schema={offlineReviewSchema}
      action={offlineReviewAction}
      extra={{
        deliverableId,
        versionId,
        conclusion,
        ...(conclusion === "changes_requested" && { comments }),
      }}
    >
      {(errors) => (
        <>
          <Field label="客户的答复" error={errors.conclusion} group required>
            {(control) => (
              <RadioGroup
                {...control}
                value={conclusion}
                onValueChange={setConclusion}
                options={[
                  { value: "approved", label: "确认这一版" },
                  { value: "changes_requested", label: "提出修改，扣一次修改次数" },
                ]}
              />
            )}
          </Field>
          {conclusion === "changes_requested" ? (
            <CommentsField value={comments} onChange={setComments} error={errors.comments} />
          ) : null}
        </>
      )}
    </OfflineDialog>
  );
}

export function DeleteDeliverable({
  projectId,
  deliverableId,
  name,
}: {
  projectId: string;
  deliverableId: string;
  name: string;
}) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" className="text-danger">
          删除成果
        </Button>
      }
      title={`删除“${name}”？`}
      consequence="还没有提交过的成果才能删除，已经上传的文件会一起移除。"
      actionLabel="删除成果"
      onConfirm={async () => {
        await orThrow(deleteDeliverableAction({ deliverableId }));
        router.replace(adminProjectHref(projectId));
      }}
    />
  );
}
