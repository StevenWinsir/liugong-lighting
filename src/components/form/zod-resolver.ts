import type { FieldErrors, FieldValues, Resolver } from "react-hook-form";
import type { z } from "zod";
import { toFieldErrors } from "./action-result";

/** 让 React Hook Form 使用与服务端共用的 Zod 规则，每项只取第一条错误。 */
export const zodResolver =
  <T extends FieldValues, Output extends FieldValues>(
    schema: z.ZodType<Output, T>,
  ): Resolver<T, unknown, Output> =>
  (values) => {
    const parsed = schema.safeParse(values);
    if (parsed.success) return { values: parsed.data, errors: {} };
    const errors = Object.entries(toFieldErrors(parsed.error.issues)).map(([name, message]) => [
      name,
      { type: "zod", message },
    ]);
    return { values: {}, errors: Object.fromEntries(errors) as FieldErrors<T> };
  };
