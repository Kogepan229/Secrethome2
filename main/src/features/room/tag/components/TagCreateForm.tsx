"use client";
import { getFormProps, getInputProps, useForm } from "@conform-to/react";
import { parseWithZod } from "@conform-to/zod/v4";
import { createId } from "@paralleldrive/cuid2";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";

import { BasicButton } from "@/components/BasicButton";
import { ErrorMessage } from "@/components/form/FormErrorMessage";
import { FormHidden } from "@/components/form/FormHidden";
import { formControlClass } from "@/components/form/formStyles";
import { createTagAction } from "../actions";
import { createTagSchema } from "../schema";

export function TagCreateForm({ tagGroupId }: { tagGroupId: string }) {
  const router = useRouter();
  const [formId, setFormId] = useState<string>();
  const [lastResult, action] = useActionState(createTagAction, undefined);
  const [form, fields] = useForm({
    id: formId,
    lastResult,
    onValidate({ formData }) {
      return parseWithZod(formData, { schema: createTagSchema });
    },
    onSubmit(e) {
      e.stopPropagation();
    },
    defaultValue: { groupId: tagGroupId },
    shouldValidate: "onBlur",
    shouldRevalidate: "onInput",
  });

  useEffect(() => {
    if (lastResult?.status === "success") {
      setFormId(createId());
      router.refresh();
    }
  }, [lastResult, router]);

  return (
    <form {...getFormProps(form)} action={action}>
      <div className="flex gap-2">
        <input
          {...getInputProps(fields.name, { type: "text" })}
          aria-label="タグ名"
          placeholder="タグ名"
          spellCheck="false"
          autoComplete="off"
          key={fields.name.key}
          className={`${formControlClass} h-9 min-w-0`}
        />
        <FormHidden field={fields.groupId} />
        <BasicButton type="submit" disabled={!createTagSchema.safeParse(form.value).success} className="min-w-16 shrink-0">
          追加
        </BasicButton>
      </div>
      <ErrorMessage message={form.status === "error" ? (fields.name.errors ?? form.errors) : undefined} />
    </form>
  );
}
