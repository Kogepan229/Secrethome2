"use client";
import { useEffect, useRef, useState } from "react";
import { useProgressBar } from "@/components/form/ProgressBar";
import type { UploadFileDescriptor } from "../utils/uploadHash";
import { describeUploadFiles, getUploadErrorMessage, type PreparedUpload, runUploadSession } from "../utils/uploadSession";

const MAX_UPLOAD_BYTES = 2 * 1024 ** 3;

export function useUploadSession() {
  const [phase, setPhase] = useState<"preparing" | "uploading">();
  const [isQueued, setIsQueued] = useState(false);
  const [uploadError, setUploadError] = useState<string>();
  const active = useRef<AbortController | null>(null);
  const isUploading = phase !== undefined;
  const label = phase === "preparing" ? "アップロード準備中" : phase === "uploading" ? "アップロード中" : undefined;
  const { progressBar, updateProgress } = useProgressBar(label);

  useEffect(() => () => active.current?.abort(), []);

  async function startUpload(
    { video, files }: { video?: File; files: readonly File[] },
    prepare: (describe: (file: File) => UploadFileDescriptor) => PreparedUpload,
  ) {
    if (active.current) return;
    const uploadFiles = video ? [video, ...files] : files;
    const totalBytes = uploadFiles.reduce((total, file) => total + file.size, 0);
    if (totalBytes > MAX_UPLOAD_BYTES) {
      setUploadError("送信するファイルの合計は2 GiB以下にしてください。");
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setPhase(uploadFiles.length > 0 ? "preparing" : "uploading");
    setIsQueued(false);
    setUploadError(undefined);
    updateProgress(0);
    try {
      const descriptors = await describeUploadFiles(uploadFiles, video, updateProgress, controller.signal);
      controller.signal.throwIfAborted();
      const prepared = prepare((file) => {
        const descriptor = descriptors.get(file);
        if (!descriptor) throw new Error("アップロード元のファイルが見つかりません");
        return descriptor;
      });
      setPhase("uploading");
      updateProgress(0);
      await runUploadSession(prepared, updateProgress, controller.signal);
      if (!controller.signal.aborted) setIsQueued(true);
    } catch (error) {
      if (!controller.signal.aborted) setUploadError(await getUploadErrorMessage(error));
    } finally {
      if (!controller.signal.aborted) setPhase(undefined);
      active.current = null;
    }
  }

  return { isUploading, isQueued, uploadError, progressBar, startUpload };
}
