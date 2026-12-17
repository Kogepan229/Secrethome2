"use client";
import { useCallback, useMemo, useRef, useState } from "react";

export const useProgressBar = (enabled: boolean) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);

  const focusProgressBar = useCallback(() => {
    scrollRef.current?.scrollIntoView();
  }, []);

  const updateProgress = useCallback((value: number) => setProgress(Math.min(100, Math.max(0, value))), []);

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
    updateProgress,
  };
};
