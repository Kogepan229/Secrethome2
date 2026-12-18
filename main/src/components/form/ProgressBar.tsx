"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export const useProgressBar = (label?: string) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);

  const visible = label !== undefined;
  useEffect(() => {
    if (visible) scrollRef.current?.scrollIntoView();
  }, [visible]);

  const updateProgress = useCallback((value: number) => setProgress(Math.min(100, Math.max(0, value))), []);

  const progressBar = label ? (
    <div ref={scrollRef} className="mb-3">
      <span className="text-xs text-disabled-gray" role="status">
        {label}
      </span>
      <div className="flex items-center gap-3">
        <progress aria-label={label} value={progress} max={100} className="grow" />
        <span className="w-10 text-right text-xs tabular-nums text-disabled-gray">{progress}%</span>
      </div>
    </div>
  ) : null;

  return {
    progressBar,
    updateProgress,
  };
};
