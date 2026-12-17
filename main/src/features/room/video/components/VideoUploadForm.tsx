"use client";
import { getFormProps, useForm } from "@conform-to/react";
import { parseWithZod } from "@conform-to/zod/v4";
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
import { describeFile, describeVideoFile, getVideoPartSources } from "../../common/utils/uploadSession";
import { uploadVideoContentInfoSchema, uploadVideoContentSchema } from "../schema";
import { FormInputVideo } from "./FormInputVideo";

export type VideoUploadFormProps = {
  roomId: string;
  tagGroups: Promise<TagGroupSchema[]>;
};

export function VideoUploadForm(props: VideoUploadFormProps) {
  const { isUploading, isQueued, uploadError, progressBar, startUpload } = useUploadSession();
  const [selectedTagList, setSelectedTagList] = useState<TagSchema[]>([]);

  const [form, fields] = useForm({
    onValidate({ formData }) {
      return parseWithZod(formData, { schema: uploadVideoContentSchema });
    },
    defaultValue: { roomId: props.roomId },
    shouldValidate: "onBlur",
    shouldRevalidate: "onInput",
    onSubmit: async (e) => {
      e.preventDefault();

      const info = await uploadVideoContentInfoSchema.safeParseAsync(form.value);
      if (!info.success || !form.value || !form.value.thumbnail || !form.value.video) {
        return;
      }

      const video = form.value.video;
      const thumbnailFile = form.value.thumbnail;
      await startUpload([video, thumbnailFile], async () => {
        const [source, thumbnail] = await Promise.all([describeVideoFile(video), describeFile(thumbnailFile)]);
        return {
          request: {
            operation: "create",
            roomId: props.roomId,
            title: info.data.title,
            description: info.data.description,
            tagIds: selectedTagList.map((tag) => tag.id),
            media: { type: "video", source, thumbnail },
          },
          sources: (session) => getVideoPartSources(session, video, thumbnailFile),
        };
      });
    },
  });

  return (
    <>
      <Form {...getFormProps(form)}>
        <FormInputText label="タイトル" field={fields.title} />
        <FormInputTextArea label="概要" field={fields.description} />
        <FormTag label={"タグ"} tagGroups={props.tagGroups} selectedTags={selectedTagList} setSelectedTags={setSelectedTagList} />
        <FormInputVideo videoField={fields.video} thumbnailField={fields.thumbnail} />
        <FormHidden field={fields.roomId} />
        <FormBottom formErrors={uploadError ?? form.errors}>
          {progressBar}
          <FormSubmitCalcel
            cancelText="戻る"
            hrefCancel={`/${props.roomId}/manager`}
            submitText="アップロード"
            dirty={form.dirty}
            disabled={!uploadVideoContentSchema.safeParse(form.value).success || isUploading}
          />
        </FormBottom>
      </Form>
      <MessageModal open={isQueued} message="アップロードを受け付けました" closeText="処理状況へ" onClose={`/${props.roomId}/manager`} />
    </>
  );
}
