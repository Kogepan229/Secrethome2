"use client";
import { useEffect, useRef, useState } from "react";
import { useProgressBar } from "@/components/form/ProgressBar";
import { getUploadErrorMessage, type PreparedUpload, runUploadSession } from "../utils/uploadSession";

const MAX_UPLOAD_BYTES = 2 * 1024 ** 3;

export function useUploadSession() {
  const [isUploading, setIsUploading] = useState(false);
  const [isQueued, setIsQueued] = useState(false);
  const [uploadError, setUploadError] = useState<string>();
  const active = useRef<AbortController | null>(null);
  const { focusProgressBar, progressBar, updateProgress } = useProgressBar(isUploading);

  useEffect(() => () => active.current?.abort(), []);

  async function startUpload(files: readonly (File | undefined)[], prepare: () => Promise<PreparedUpload>) {
    if (active.current) return;
    const totalBytes = files.reduce((total, file) => total + (file?.size ?? 0), 0);
    if (totalBytes > MAX_UPLOAD_BYTES) {
      setUploadError("送信するファイルの合計は2 GiB以下にしてください。");
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setIsUploading(true);
    setIsQueued(false);
    setUploadError(undefined);
    updateProgress(0);
    focusProgressBar();
    try {
      const prepared = await prepare();
      await runUploadSession(prepared, updateProgress, controller.signal);
      if (!controller.signal.aborted) setIsQueued(true);
    } catch (error) {
      if (!controller.signal.aborted) setUploadError(await getUploadErrorMessage(error));
    } finally {
      if (!controller.signal.aborted) setIsUploading(false);
      active.current = null;
    }
  }

  return { isUploading, isQueued, uploadError, progressBar, startUpload };
}
