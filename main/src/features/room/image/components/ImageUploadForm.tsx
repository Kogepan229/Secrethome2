"use client";
import { getFormProps, useForm } from "@conform-to/react";
import { parseWithZod } from "@conform-to/zod/v4";
import { createId } from "@paralleldrive/cuid2";
import { useState } from "react";

import { Form } from "@/components/form/Form";
import { FormBottom } from "@/components/form/FormBottom";
import { FormHidden } from "@/components/form/FormHidden";
import { FormInputText } from "@/components/form/FormInputText";
import { FormInputTextArea } from "@/components/form/FormInputTextArea";
import { FormSubmitCalcel } from "@/components/form/FormSubmitCancel";
import { MessageModal } from "@/components/MessageModal";
import { FormTag } from "../../common/components/FormTag";
import { useUploadSession } from "../../common/hooks/useUploadSession";
import type { TagGroupSchema, TagSchema } from "../../common/schema";
import { describeFile, getImagePartSources } from "../../common/utils/uploadSession";
import { uploadImageContentSchema } from "../schema";
import { FormInputImages } from "./FormInputImages";

export type ImageUploadFormProps = {
  roomId: string;
  tagGroups: Promise<TagGroupSchema[]>;
};

export function ImageUploadForm(props: ImageUploadFormProps) {
  const { isUploading, isQueued, uploadError, progressBar, startUpload } = useUploadSession();
  const [selectedTagList, setSelectedTagList] = useState<TagSchema[]>([]);

  const [form, fields] = useForm({
    onValidate({ formData }) {
      return parseWithZod(formData, { schema: uploadImageContentSchema });
    },
    defaultValue: { roomId: props.roomId },
    shouldValidate: "onBlur",
    shouldRevalidate: "onInput",
    onSubmit: async (e) => {
      e.preventDefault();

      const info = await uploadImageContentSchema.safeParseAsync(form.value);
      if (!info.success) {
        return;
      }

      const files = info.data.images;
      const entries = files.map((file) => ({ clientId: createId(), file }));
      const filesByClientId = new Map(entries.map((entry) => [entry.clientId, entry.file]));
      await startUpload(files, async () => {
        const manifest = [];
        for (const entry of entries) {
          manifest.push({ kind: "upload" as const, clientId: entry.clientId, file: await describeFile(entry.file) });
        }
        return {
          request: {
            operation: "create",
            roomId: props.roomId,
            title: info.data.title,
            description: info.data.description,
            tagIds: selectedTagList.map((tag) => tag.id),
            media: { type: "image", manifest },
          },
          sources: (session) => getImagePartSources(session, filesByClientId),
        };
      });
    },
  });

  return (
    <>
      <Form {...getFormProps(form)} className="max-w-full">
        <FormInputText label="タイトル" field={fields.title} />
        <FormInputTextArea label="概要" field={fields.description} />
        <FormTag label={"タグ"} tagGroups={props.tagGroups} selectedTags={selectedTagList} setSelectedTags={setSelectedTagList} />
        <FormInputImages imagesField={fields.images} />
        <FormHidden field={fields.roomId} />
        <FormBottom formErrors={uploadError ?? form.errors}>
          {progressBar}
          <FormSubmitCalcel
            cancelText="戻る"
            hrefCancel={`/${props.roomId}/manager`}
            submitText="アップロード"
            dirty={form.dirty}
            disabled={!uploadImageContentSchema.safeParse(form.value).success || isUploading}
          />
        </FormBottom>
      </Form>
      <MessageModal open={isQueued} message="アップロードを受け付けました" closeText="処理状況へ" onClose={`/${props.roomId}/manager`} />
    </>
  );
}
