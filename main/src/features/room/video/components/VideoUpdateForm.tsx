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
import { getContentPageUrl, getThumbnailUrl } from "@/utils/urls";
import { FormTag } from "../../common/components/FormTag";
import { useUploadSession } from "../../common/hooks/useUploadSession";
import type { TagGroupSchema, TagSchema } from "../../common/schema";
import { describeFile, describeVideoFile, getVideoPartSources } from "../../common/utils/uploadSession";
import { type UpdateVideoContentSchema, updateVideoContentInfoSchema, updateVideoContentSchema } from "../schema";
import { getOriginalVideoUrl, getVideoPlaybackUrl } from "../utils/videoUrl";
import { FormInputVideo } from "./FormInputVideo";

type inititlValue = Omit<UpdateVideoContentSchema, "video" | "thumbnail"> & {
  videoId: string | null;
  videoPlaybackMode: "hls" | "direct" | null;
  videoStorageKey: string | null;
  thumbnailId: string | null;
};

export type VideoUpdateFormProps = {
  roomId: string;
  initialValue: inititlValue;
  initialTags: TagSchema[];
  tagGroups: Promise<TagGroupSchema[]>;
};

export function VideoUpdateForm(props: VideoUpdateFormProps) {
  const {
    videoId: initialVideoId,
    videoPlaybackMode,
    videoStorageKey,
    thumbnailId: initialThumbnailId,
    ...inititlValue
  } = props.initialValue;

  const { isUploading, isQueued, uploadError, progressBar, startUpload } = useUploadSession();
  const [selectedTagList, setSelectedTagList] = useState<TagSchema[]>(props.initialTags);

  const [form, fields] = useForm<UpdateVideoContentSchema>({
    onValidate({ formData }) {
      return parseWithZod(formData, { schema: updateVideoContentSchema });
    },
    defaultValue: inititlValue,
    shouldValidate: "onBlur",
    shouldRevalidate: "onInput",
    onSubmit: async (e) => {
      e.preventDefault();

      const info = await updateVideoContentInfoSchema.safeParseAsync(form.value);
      if (!info.success || !form.value) {
        return;
      }

      const video = form.value.video instanceof File && form.value.video.size > 0 ? form.value.video : undefined;
      const thumbnail = form.value.thumbnail instanceof File && form.value.thumbnail.size > 0 ? form.value.thumbnail : undefined;
      await startUpload([video, thumbnail], async () => {
        const [source, thumbnailInfo] = await Promise.all([
          video ? describeVideoFile(video) : undefined,
          thumbnail ? describeFile(thumbnail) : undefined,
        ]);
        return {
          request: {
            operation: "update",
            roomId: props.roomId,
            contentId: props.initialValue.id,
            title: info.data.title,
            description: info.data.description,
            tagIds: selectedTagList.map((tag) => tag.id),
            media: { type: "video", source, thumbnail: thumbnailInfo },
          },
          sources: (session) => getVideoPartSources(session, video, thumbnail),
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
        <FormInputVideo
          videoField={fields.video}
          thumbnailField={fields.thumbnail}
          initialVideoUrl={
            initialVideoId && videoPlaybackMode && videoStorageKey
              ? getVideoPlaybackUrl({ assetId: initialVideoId, playbackMode: videoPlaybackMode, storageKey: videoStorageKey })
              : undefined
          }
          initialVideoMode={videoPlaybackMode ?? undefined}
          initialOriginalVideoUrl={videoStorageKey ? getOriginalVideoUrl(videoStorageKey) : undefined}
          initialThumbnailUrl={initialThumbnailId ? getThumbnailUrl(initialThumbnailId) : undefined}
        />
        <FormHidden field={fields.id} />
        <FormBottom formErrors={uploadError ?? form.errors}>
          {progressBar}
          <FormSubmitCalcel
            cancelText="戻る"
            hrefCancel={getContentPageUrl(props.roomId, props.initialValue.id)}
            submitText="更新"
            dirty={form.dirty}
            disabled={!updateVideoContentSchema.safeParse(form.value).success || isUploading}
          />
        </FormBottom>
      </Form>
      <MessageModal open={isQueued} message="更新を受け付けました" closeText="処理状況へ" onClose={`/${props.roomId}/manager`} />
    </>
  );
}
