"use client";
import { getFormProps, useForm } from "@conform-to/react";
import { parseWithZod } from "@conform-to/zod/v4";
import Link from "next/link";
import { useActionState } from "react";
import { BasicButton } from "@/components/BasicButton";
import { ContentsGridHeader } from "@/components/ContentsGridHeader";
import { Form } from "@/components/form/Form";
import { FormInputText } from "@/components/form/FormInputText";
import { accessRoomAction } from "@/features/room/common/actions";
import { accessRoomSchema } from "@/features/room/common/schema";

export default function Home() {
  const [lastResult, action] = useActionState(accessRoomAction, undefined);
  const [form, fields] = useForm({
    lastResult,
    onValidate({ formData }) {
      return parseWithZod(formData, { schema: accessRoomSchema });
    },
    shouldValidate: "onBlur",
    shouldRevalidate: "onInput",
  });

  return (
    <div>
      <header className="relative z-10 flex h-header w-full justify-center bg-primary shadow-md shadow-black/10">
        <Link
          href={"/"}
          className="font-oswald text-2xl leading-(--h-header) tracking-wide text-white-primary transition-opacity hover:opacity-80"
        >
          Secret Home
        </Link>
      </header>
      <main className="m-auto mt-12 w-[60%] max-sm:w-[90%]">
        <ContentsGridHeader title="ルームアクセス" />
        <Form {...getFormProps(form)} action={action} className="mt-4 rounded-xl border border-border-light-gray bg-white px-6 pt-1 pb-6 shadow-sm">
          <FormInputText field={fields.accessKey} label="key" />
          <BasicButton type="submit" className="mt-6 w-full" disabled={!accessRoomSchema.safeParse(form.value).success}>
            アクセス
          </BasicButton>
        </Form>
      </main>
    </div>
  );
}
