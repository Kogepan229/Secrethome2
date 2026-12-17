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
        <div ref={scrollRef} className="mb-3 flex items-center gap-3">
          <progress value={progress} max="100" className="grow" />
          <span className="w-10 text-right text-xs tabular-nums text-disabled-gray">{progress}%</span>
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
