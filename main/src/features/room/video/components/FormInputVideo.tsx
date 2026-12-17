"use client";
import { type FieldMetadata, getInputProps } from "@conform-to/react";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { BasicButton } from "@/components/BasicButton";
import { ErrorMessage } from "@/components/form/FormErrorMessage";
import { formStyles } from "@/components/form/formStyles";
import { VideoPlayer } from "./VideoPlayer";

type FormInputVideoProps = {
  videoField: FieldMetadata;
  thumbnailField: FieldMetadata;
  initialVideoUrl?: string;
  initialVideoMode?: "hls" | "direct";
  initialOriginalVideoUrl?: string;
  initialThumbnailUrl?: string;
};

export function FormInputVideo({
  videoField,
  thumbnailField,
  initialVideoUrl,
  initialVideoMode,
  initialOriginalVideoUrl,
  initialThumbnailUrl,
}: FormInputVideoProps) {
  const [selectedVideoUrl, setSelectedVideoUrl] = useState<string>();
  const [selectedThumbnailUrl, setSelectedThumbnailUrl] = useState<string>();
  const videoRef = useRef<HTMLVideoElement>(null);
  const inputThumbnailRef = useRef<HTMLInputElement>(null);
  const thumbnailSrc = selectedThumbnailUrl ?? initialThumbnailUrl;

  function handleOnChangeVideo(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setSelectedVideoUrl(file ? URL.createObjectURL(file) : undefined);
  }

  function handleOnChangeThumbnail(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setSelectedThumbnailUrl(file ? URL.createObjectURL(file) : undefined);
  }

  function loadThumbnailFromVideo() {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!inputThumbnailRef.current || !blob) return;

        const dt = new DataTransfer();
        const file = new File([blob], "image.webp", { type: blob.type });
        setSelectedThumbnailUrl(URL.createObjectURL(file));

        dt.items.add(file);
        inputThumbnailRef.current.files = dt.files;
      },
      "image/webp",
      1,
    );
  }

  useEffect(() => {
    if (selectedVideoUrl) return () => URL.revokeObjectURL(selectedVideoUrl);
  }, [selectedVideoUrl]);

  useEffect(() => {
    if (selectedThumbnailUrl) return () => URL.revokeObjectURL(selectedThumbnailUrl);
  }, [selectedThumbnailUrl]);

  return (
    <>
      <div className={formStyles.wrapper()}>
        <span className={formStyles.label()}>動画ファイル</span>
        <input
          {...getInputProps(videoField, { type: "file" })}
          accept="video/mp4,video/quicktime,video/webm"
          className="block w-full mt-1 file:h-8 cursor-pointer file:rounded-lg file:p-1.5 file:leading-4 file:bg-white file:border file:border-border-primary file:text-black hover:file:bg-hover-gray active:file:bg-active-gray file:cursor-pointer"
          onChange={handleOnChangeVideo}
        />
        <ErrorMessage message={videoField.errors} />
        <div className="mt-1">
          <VideoPlayer
            src={selectedVideoUrl ?? initialVideoUrl}
            playbackMode={selectedVideoUrl ? "direct" : initialVideoMode}
            originalUrl={selectedVideoUrl ? undefined : initialOriginalVideoUrl}
            label="動画プレビュー"
            videoRef={videoRef}
          />
        </div>
      </div>
      <div className={formStyles.wrapper()}>
        <span className={formStyles.label()}>サムネイル</span>
        <input
          {...getInputProps(thumbnailField, { type: "file" })}
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="block w-full mt-1 file:h-8 cursor-pointer file:rounded-lg file:p-1.5 file:leading-4 file:bg-white file:border file:border-border-primary file:text-black hover:file:bg-hover-gray active:file:bg-active-gray file:cursor-pointer"
          onChange={handleOnChangeThumbnail}
          ref={inputThumbnailRef}
        />
        <BasicButton onClick={loadThumbnailFromVideo} className="h-8 mt-1 p-1.5 leading-4">
          動画からセーブ
        </BasicButton>
        <ErrorMessage message={thumbnailField.errors} />
        {thumbnailSrc ? <img src={thumbnailSrc} alt="thumbnail" className="w-full mt-1" /> : null}
      </div>
    </>
  );
}
