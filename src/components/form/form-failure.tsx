import { messages } from "@/config/messages";
import { Alert } from "../ui/alert";
import type { ActionFailure } from "./action-result";

/** 整张表单的失败原因。只有某一项填错时，原因已写在该项下方，这里不再重复。 */
export function FormFailure({ failure }: { failure: ActionFailure | undefined }) {
  if (!failure || failure.fieldErrors) return null;
  return (
    <Alert tone="danger" title={failure.message}>
      {failure.trackingId ? (
        <>
          {messages.trackingIdHint}
          <code className="font-mono break-all text-heading">{failure.trackingId}</code>
        </>
      ) : null}
    </Alert>
  );
}
