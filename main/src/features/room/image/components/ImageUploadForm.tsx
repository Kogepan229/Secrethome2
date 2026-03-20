"use client";
import { getFormProps, type SubmissionResult, useForm } from "@conform-to/react";
import { parseWithZod } from "@conform-to/zod/v4";
import { useState } from "react";

import { Form } from "@/components/form/Form";
import { FormBottom } from "@/components/form/FormBottom";
import { FormHidden } from "@/components/form/FormHidden";
import { FormInputText } from "@/components/form/FormInputText";
import { FormInputTextArea } from "@/components/form/FormInputTextArea";
import { FormSubmitCalcel } from "@/components/form/FormSubmitCancel";
import { useProgressBar } from "@/components/form/ProgressBar";
import { MessageModal } from "@/components/MessageModal";
import { submitContentTags } from "../../common/actions";
import { FormTag } from "../../common/components/FormTag";
import type { TagGroupSchema, TagSchema } from "../../common/schema";
import { objectToFormData } from "../../common/utils/formdata";
import { deleteImageInfo, submitUploadImageInfo } from "../actions";
import { uploadImageContentInfoSchema, uploadImageContentSchema } from "../schema";
import { FormInputImages } from "./FormInputImages";

export type ImageUploadFormProps = {
  roomId: string;
  tagGroups: Promise<TagGroupSchema[]>;
};

export function ImageUploadForm(props: ImageUploadFormProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [selectedTagList, setSelectedTagList] = useState<TagSchema[]>([]);

  const { focusProgressBar, progressBar } = useProgressBar(isUploading);

  const [lastResult, setLastResult] = useState<SubmissionResult<string[]> | null>(null);
  const [form, fields] = useForm({
    lastResult,
    onValidate({ formData }) {
      return parseWithZod(formData, { schema: uploadImageContentSchema });
    },
    defaultValue: { roomId: props.roomId },
    shouldValidate: "onBlur",
    shouldRevalidate: "onInput",
    onSubmit: async (e) => {
      e.preventDefault();

      const info = await uploadImageContentInfoSchema.safeParseAsync(form.value);
      if (!info.success || !form.value || !form.value.images) {
        return;
      }

      setIsUploading(true);
      focusProgressBar();

      const resultInfo = await submitUploadImageInfo(objectToFormData(info.data));
      if (resultInfo.id === null) {
        setLastResult(resultInfo.submission);
        setIsUploading(false);
        return;
      }

      const resultTags = await submitContentTags({
        id: resultInfo.id,
        tags: selectedTagList.map((tag) => tag.id),
      });
      if (!resultTags) {
        // TODO: set error
        await deleteImageInfo(resultInfo.id);
        setIsUploading(false);
        return;
      }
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
        <FormBottom formErrors={form.errors}>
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
      <MessageModal open={form.status === "success"} message="追加しました" closeText="戻る" onClose={`/${props.roomId}/manager`} />
    </>
  );
}
