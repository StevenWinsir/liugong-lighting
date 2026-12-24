"use client";

import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { projectLimits } from "@/config/limits";

/** 修改意见：一条说一件事，方便逐条处理和核对（R7-08）。 */
export function CommentsField({
  value,
  onChange,
  error,
}: {
  value: readonly string[];
  onChange: (value: string[]) => void;
  error?: string;
}) {
  return (
    <div className="grid gap-4">
      {value.map((comment, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <Field
            label={`修改意见 ${index + 1}`}
            hint={index === 0 ? "一条写一件事，说明位置和希望的效果。" : undefined}
            error={index === 0 ? error : undefined}
            required
          >
            {(control) => (
              <Textarea
                {...control}
                rows={2}
                className="min-h-20"
                value={comment}
                maxLength={1000}
                onChange={(event) =>
                  onChange(value.map((text, i) => (i === index ? event.target.value : text)))
                }
              />
            )}
          </Field>
          <Button
            variant="ghost"
            size="icon"
            disabled={value.length === 1}
            onClick={() => onChange(value.filter((_, i) => i !== index))}
          >
            <X aria-hidden className="size-5" />
            <span className="sr-only">删除意见 {index + 1}</span>
          </Button>
        </div>
      ))}
      <Button
        variant="secondary"
        className="justify-self-start"
        disabled={value.length >= projectLimits.maxComments}
        onClick={() => onChange([...value, ""])}
      >
        <Plus aria-hidden className="size-5" />
        再加一条
      </Button>
    </div>
  );
}
