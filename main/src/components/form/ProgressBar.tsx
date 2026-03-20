"use client";
import type { Progress } from "ky";
import { useCallback, useMemo, useRef, useState } from "react";

export const useProgressBar = (enabled: boolean) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);

  const focusProgressBar = useCallback(() => {
    scrollRef.current?.scrollIntoView();
  }, []);

  const onProgress = useCallback((upload: Progress) => {
    if (!upload.totalBytes) return;
    setProgress(Math.round((upload.transferredBytes / upload.totalBytes) * 100));
  }, []);

  const progressBar = useMemo(
    () =>
      enabled ? (
        <div ref={scrollRef}>
          <span>{progress}%</span>
          <progress value={progress} max="100" />
        </div>
      ) : null,
    [enabled, progress],
  );

  return {
    focusProgressBar: focusProgressBar,
    progressBar: progressBar,
    onProgress: onProgress,
  };
};
