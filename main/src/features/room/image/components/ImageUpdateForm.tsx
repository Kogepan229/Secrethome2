"use client";
import { getFormProps, useForm } from "@conform-to/react";
import { parseWithZod } from "@conform-to/zod/v4";
import { useCallback, useMemo, useState } from "react";
import { Form } from "@/components/form/Form";
import { FormBottom } from "@/components/form/FormBottom";
import { FormHidden } from "@/components/form/FormHidden";
import { FormInputText } from "@/components/form/FormInputText";
import { FormInputTextArea } from "@/components/form/FormInputTextArea";
import { FormSubmitCalcel } from "@/components/form/FormSubmitCancel";
import { MessageModal } from "@/components/MessageModal";
import { getContentPageUrl } from "@/utils/urls";
import { FormTag } from "../../common/components/FormTag";
import { useUploadSession } from "../../common/hooks/useUploadSession";
import type { TagGroupSchema, TagSchema } from "../../common/schema";
import { describeFile, getImagePartSources } from "../../common/utils/uploadSession";
import { type UpdateImageContentSchema, updateImageContentInfoSchema, updateImageContentSchema } from "../schema";
import { type ExistingImageInput, FormInputImages, type ImageInputEntry } from "./FormInputImages";

export type ImageUpdateFormProps = {
  roomId: string;
  initialValue: Pick<UpdateImageContentSchema, "id" | "title" | "description">;
  initialImages: ExistingImageInput[];
  initialTags: TagSchema[];
  tagGroups: Promise<TagGroupSchema[]>;
};

export function ImageUpdateForm(props: ImageUpdateFormProps) {
  const { isUploading, isQueued, uploadError, progressBar, startUpload } = useUploadSession();
  const [selectedTagList, setSelectedTagList] = useState<TagSchema[]>(props.initialTags);
  const [entries, setEntries] = useState<ImageInputEntry[]>([]);
  const handleEntriesChange = useCallback((nextEntries: ImageInputEntry[]) => setEntries(nextEntries), []);

  const [form, fields] = useForm<UpdateImageContentSchema>({
    onValidate({ formData }) {
      return parseWithZod(formData, { schema: updateImageContentSchema });
    },
    defaultValue: props.initialValue,
    shouldValidate: "onBlur",
    shouldRevalidate: "onInput",
    onSubmit: async (event) => {
      event.preventDefault();
      const info = await updateImageContentInfoSchema.safeParseAsync(form.value);
      if (!info.success || entries.length === 0) return;

      const newFiles = entries.flatMap((entry) => (entry.kind === "upload" ? [entry.file] : []));
      await startUpload(newFiles, async () => {
        const manifest = [];
        const filesByClientId = new Map<string, File>();
        for (const entry of entries) {
          if (entry.kind === "existing") {
            manifest.push({ kind: "existing" as const, assetId: entry.assetId });
          } else {
            filesByClientId.set(entry.key, entry.file);
            manifest.push({ kind: "upload" as const, clientId: entry.key, file: await describeFile(entry.file) });
          }
        }
        return {
          request: {
            operation: "update",
            roomId: props.roomId,
            contentId: props.initialValue.id,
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

  const imageDirty = useMemo(() => {
    if (entries.length !== props.initialImages.length) return true;
    return entries.some((entry, index) => entry.kind === "upload" || entry.assetId !== props.initialImages[index]?.assetId);
  }, [entries, props.initialImages]);

  return (
    <>
      <Form {...getFormProps(form)} className="max-w-full">
        <FormInputText label="タイトル" field={fields.title} />
        <FormInputTextArea label="概要" field={fields.description} />
        <FormTag label="タグ" tagGroups={props.tagGroups} selectedTags={selectedTagList} setSelectedTags={setSelectedTagList} />
        <FormInputImages imagesField={fields.images} initialImages={props.initialImages} onEntriesChange={handleEntriesChange} />
        <FormHidden field={fields.id} />
        <FormBottom formErrors={uploadError ?? form.errors}>
          {progressBar}
          <FormSubmitCalcel
            cancelText="戻る"
            hrefCancel={getContentPageUrl(props.roomId, props.initialValue.id)}
            submitText="更新"
            dirty={form.dirty || imageDirty}
            disabled={!updateImageContentInfoSchema.safeParse(form.value).success || entries.length === 0 || isUploading}
          />
        </FormBottom>
      </Form>
      <MessageModal open={isQueued} message="更新を受け付けました" closeText="処理状況へ" onClose={`/${props.roomId}/manager`} />
    </>
  );
}
