"use client";

import { useRouter } from "next/navigation";
import { FormFailure } from "@/components/form/form-failure";
import { useSave } from "@/components/form/use-save";
import { Button } from "@/components/ui/button";
import { adminQuoteEditHref } from "@/config/routes";
import { createQuoteAction } from "../quotes/actions";

/** 编制报价或新建版本，然后进入编辑页。已经有草稿时直接打开它。 */
export function CreateQuote({
  inquiryId,
  label,
  variant = "secondary",
}: {
  inquiryId: string;
  label: string;
  variant?: "primary" | "secondary";
}) {
  const router = useRouter();
  const { failure, save, buttonProps } = useSave(createQuoteAction, ({ quoteId }) =>
    router.push(adminQuoteEditHref(quoteId)),
  );
  return (
    <div className="grid gap-3">
      <Button
        {...buttonProps}
        variant={variant}
        className="justify-self-start"
        onClick={() => save({ inquiryId })}
      >
        {label}
      </Button>
      <FormFailure failure={failure} />
    </div>
  );
}
