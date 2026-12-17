"use client";

import Hls from "hls.js";
import { type KeyboardEvent, type ReactNode, type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";

type Props = {
  src?: string;
  playbackMode?: "hls" | "direct";
  originalUrl?: string;
  label: string;
  videoRef?: RefObject<HTMLVideoElement | null>;
};

function ControlButton({
  label,
  onClick,
  disabled,
  small,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  small?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="grid size-11 shrink-0 cursor-pointer place-items-center text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white disabled:cursor-default disabled:text-gray-500 md:size-12"
    >
      <svg aria-hidden="true" className={small ? "size-7" : "size-9"} viewBox="0 0 24 24" fill="currentColor">
        {children}
      </svg>
    </button>
  );
}

function formatTime(time: number) {
  const seconds = Math.round(time);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts = [minutes, seconds % 60].map((part) => String(part).padStart(2, "0"));
  if (hours) parts.unshift(String(hours));
  return parts.join(":");
}

export function VideoPlayer({ src, playbackMode = "direct", originalUrl, label, videoRef }: Props) {
  const container = useRef<HTMLFieldSetElement>(null);
  const internalRef = useRef<HTMLVideoElement>(null);
  const ref = videoRef ?? internalRef;
  const hideTimer = useRef<number | undefined>(undefined);
  const playAttempt = useRef(0);
  const volumeControls = useRef<HTMLDivElement>(null);
  const volumeButton = useRef<HTMLButtonElement>(null);
  const volumePanelId = useId();
  const [failed, setFailed] = useState(false);
  const [playbackStartError, setPlaybackStartError] = useState<string>();
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [canAdjustVolume, setCanAdjustVolume] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [mouseActive, setMouseActive] = useState(true);
  const [browserFullscreen, setBrowserFullscreen] = useState(false);
  const [viewportFullscreen, setViewportFullscreen] = useState(false);
  const fullscreen = browserFullscreen || viewportFullscreen;

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    // Test a detached element so the probe doesn't change or save the player's volume.
    const probe = document.createElement("video");
    probe.volume = 0.5;
    setCanAdjustVolume(probe.volume === 0.5);
    const saved = localStorage.getItem("volume");
    const volume = saved === null ? 100 : Number(saved);
    if (Number.isFinite(volume) && volume >= 0 && volume <= 100) video.volume = volume / 100;
    video.muted = localStorage.getItem("mute") === "true";
    setVolume(video.volume);
    setMuted(video.muted);
  }, [ref]);

  const startPlayback = useCallback(async (video: HTMLVideoElement) => {
    const attempt = ++playAttempt.current;
    setPlaybackStartError(undefined);
    try {
      await video.play();
    } catch (error) {
      if (attempt !== playAttempt.current) return;
      setPlaybackStartError(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "再生がブロックされました。再生ボタンを押して再試行してください。"
          : "再生を開始できませんでした。再生ボタンを押して再試行してください。",
      );
    }
  }, []);

  useEffect(() => {
    const video = ref.current;
    setFailed(false);
    setPlaybackStartError(undefined);
    setReady(false);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    if (!video || !src) return;

    let hls: Hls | undefined;
    let usingOriginal = playbackMode === "direct";
    let resumeFrom: { time: number; playing: boolean } | undefined;

    function restorePosition() {
      if (!resumeFrom || !video) return;
      const { time, playing } = resumeFrom;
      resumeFrom = undefined;
      if (time > 0 && Number.isFinite(video.duration)) video.currentTime = Math.min(time, video.duration);
      if (playing) void startPlayback(video);
    }

    function handlePlaybackError() {
      playAttempt.current++;
      setPlaybackStartError(undefined);
      if (video && !usingOriginal && originalUrl && originalUrl !== src) {
        usingOriginal = true;
        resumeFrom = { time: video.currentTime, playing: !video.paused && !video.ended };
        hls?.destroy();
        hls = undefined;
        video.src = originalUrl;
        video.load();
        return;
      }
      setReady(false);
      setPlaying(false);
      setFailed(true);
    }

    video.addEventListener("error", handlePlaybackError);
    video.addEventListener("loadedmetadata", restorePosition);
    if (playbackMode === "hls" && !video.canPlayType("application/vnd.apple.mpegurl")) {
      if (Hls.isSupported()) {
        hls = new Hls();
        hls.on(Hls.Events.ERROR, (_event, error) => {
          if (error.fatal) handlePlaybackError();
        });
        hls.attachMedia(video);
        hls.loadSource(src);
      } else {
        handlePlaybackError();
      }
    } else {
      video.src = src;
      video.load();
    }

    return () => {
      playAttempt.current++;
      video.removeEventListener("error", handlePlaybackError);
      video.removeEventListener("loadedmetadata", restorePosition);
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
    };
  }, [originalUrl, playbackMode, ref, src, startPlayback]);

  useEffect(() => {
    function onFullscreenChange() {
      setBrowserFullscreen(document.fullscreenElement === container.current);
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!viewportFullscreen) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function exitOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") setViewportFullscreen(false);
    }
    document.addEventListener("keydown", exitOnEscape);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", exitOnEscape);
    };
  }, [viewportFullscreen]);

  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  useEffect(() => {
    if (!volumeOpen) return;
    function closeVolumeOnOutsidePress(event: PointerEvent) {
      if (event.target instanceof Node && !volumeControls.current?.contains(event.target)) setVolumeOpen(false);
    }
    document.addEventListener("pointerdown", closeVolumeOnOutsidePress);
    return () => document.removeEventListener("pointerdown", closeVolumeOnOutsidePress);
  }, [volumeOpen]);

  function showMouseControls() {
    setMouseActive(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setMouseActive(false), 2000);
  }

  function togglePlayback() {
    const video = ref.current;
    if (!video || !ready) return;
    if (video.paused) {
      showMouseControls();
      void startPlayback(video);
    } else {
      playAttempt.current++;
      video.pause();
    }
  }

  function seek(time: number) {
    const video = ref.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Math.max(0, Math.min(video.duration, time));
    setCurrentTime(video.currentTime);
  }

  function skip(offset: number) {
    const video = ref.current;
    if (video) seek(video.currentTime + offset);
  }

  function onShortcut(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLInputElement) return;
    if (event.key === "ArrowLeft" || event.key === "j") {
      event.preventDefault();
      skip(-5);
    } else if (event.key === "ArrowRight" || event.key === "l") {
      event.preventDefault();
      skip(5);
    }
  }

  function toggleMute() {
    const video = ref.current;
    if (video) video.muted = !video.muted;
  }

  function changeVolume(volume: number) {
    const video = ref.current;
    if (!video) return;
    video.volume = volume;
    if (volume > 0) video.muted = false;
  }

  function toggleFullscreen() {
    if (viewportFullscreen) {
      setViewportFullscreen(false);
    } else if (browserFullscreen) {
      void document.exitFullscreen().catch(() => undefined);
    } else if (document.fullscreenEnabled && container.current?.requestFullscreen) {
      void container.current.requestFullscreen().catch(() => setViewportFullscreen(true));
    } else {
      setViewportFullscreen(true);
    }
  }

  const playLabel = playing ? "一時停止" : "再生";
  const progress = duration > 0 ? (Math.min(currentTime, duration) / duration) * 100 : 0;
  const volumePercent = muted ? 0 : Math.round(volume * 100);
  const volumeIcon =
    muted || volume === 0 ? (
      <path d="M3,9H7L12,4V20L7,15H3V9M16.59,12L14,9.41L15.41,8L18,10.59L20.59,8L22,9.41L19.41,12L22,14.59L20.59,16L18,13.41L15.41,16L14,14.59L16.59,12Z" />
    ) : (
      <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
    );
  const muteLabel = muted ? "ミュート解除" : "ミュート";
  const playbackError = failed ? "動画を再生できません。" : playbackStartError;
  const controlsClass =
    playing && !mouseActive && !volumeOpen
      ? "md:pointer-fine:opacity-0 md:pointer-fine:hover:opacity-100 md:pointer-fine:has-[:focus-visible]:opacity-100"
      : "";

  return (
    <fieldset
      ref={container}
      aria-label={label}
      onKeyDown={onShortcut}
      onPointerMove={(event) => {
        if (event.pointerType === "mouse") showMouseControls();
      }}
      onPointerLeave={() => setMouseActive(false)}
      className={
        viewportFullscreen ? "fixed inset-0 z-50 flex flex-col bg-black" : "relative flex min-w-0 flex-col bg-black fullscreen:size-full"
      }
    >
      <div className={fullscreen ? "relative min-h-0 flex-1" : "relative aspect-video"}>
        <video
          ref={ref}
          playsInline
          preload="metadata"
          className="block size-full bg-zinc-900 object-contain"
          onLoadedMetadata={({ currentTarget }) => {
            setDuration(Number.isFinite(currentTarget.duration) ? currentTarget.duration : 0);
            setReady(true);
            setFailed(false);
          }}
          onDurationChange={({ currentTarget }) => setDuration(Number.isFinite(currentTarget.duration) ? currentTarget.duration : 0)}
          onTimeUpdate={({ currentTarget }) => setCurrentTime(currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onEmptied={() => {
            setReady(false);
            setPlaying(false);
            setCurrentTime(0);
            setDuration(0);
          }}
          onVolumeChange={({ currentTarget }) => {
            setVolume(currentTarget.volume);
            setMuted(currentTarget.muted);
            localStorage.setItem("volume", String(currentTarget.volume * 100));
            localStorage.setItem("mute", String(currentTarget.muted));
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          disabled={!ready}
          className="absolute inset-0 cursor-pointer disabled:cursor-default"
          onClick={togglePlayback}
        />
        <div role="status" className="pointer-events-none absolute inset-x-3 top-1/2 -translate-y-1/2">
          {playbackError && <p className="rounded bg-black/80 p-3 text-center text-sm text-white">{playbackError}</p>}
        </div>
      </div>
      <div
        className={`absolute inset-x-0 bottom-0 z-10 bg-linear-to-b from-transparent via-black/20 to-black/50 text-white ${controlsClass}`}
      >
        <div className="group/seek relative mx-3 h-7 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-white md:h-4">
          <input
            type="range"
            aria-label="再生位置"
            aria-valuetext={formatTime(currentTime)}
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(currentTime, duration)}
            disabled={!ready || duration === 0}
            onChange={(event) => seek(event.currentTarget.valueAsNumber)}
            className="absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-white/20 group-hover/seek:h-[5px]"
          />
          <div
            aria-hidden="true"
            style={{ width: `${progress}%` }}
            className="pointer-events-none absolute bottom-0 left-0 h-[3px] bg-red-500 group-hover/seek:h-[5px]"
          >
            <span className="absolute top-1/2 right-0 hidden size-[13px] translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 group-hover/seek:block group-has-[:focus-visible]/seek:block pointer-coarse:block" />
          </div>
        </div>
        <div className="flex h-11 items-center md:h-12">
          <ControlButton label={playLabel} onClick={togglePlayback} disabled={!ready}>
            {playing ? <path d="M14,19H18V5H14M6,19H10V5H6V19Z" /> : <path d="M8 5v14l11-7z" />}
          </ControlButton>
          <ControlButton label="5秒戻る" onClick={() => skip(-5)} disabled={!ready || duration === 0} small>
            <path d="M12.5 3C17.15 3 21.08 6.03 22.47 10.22L20.1 11C19.05 7.81 16.04 5.5 12.5 5.5C10.54 5.5 8.77 6.22 7.38 7.38L10 10H3V3L5.6 5.6C7.45 4 9.85 3 12.5 3M9 12H15V14H11V16H13C14.11 16 15 16.9 15 18V20C15 21.11 14.11 22 13 22H9V20H13V18H9V12Z" />
          </ControlButton>
          <ControlButton label="5秒進む" onClick={() => skip(5)} disabled={!ready || duration === 0} small>
            <path d="M11.5 3C14.15 3 16.55 4 18.4 5.6L21 3V10H14L16.62 7.38C15.23 6.22 13.46 5.5 11.5 5.5C7.96 5.5 4.95 7.81 3.9 11L1.53 10.22C2.92 6.03 6.85 3 11.5 3M9 12H15V14H11V16H13C14.11 16 15 16.9 15 18V20C15 21.11 14.11 22 13 22H9V20H13V18H9V12Z" />
          </ControlButton>
          {canAdjustVolume ? (
            <div
              ref={volumeControls}
              className="group/volume relative flex shrink-0"
              onBlur={(event) => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setVolumeOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Escape" || !volumeOpen) return;
                event.stopPropagation();
                setVolumeOpen(false);
                volumeButton.current?.focus();
              }}
            >
              <ControlButton label={muteLabel} onClick={toggleMute} small>
                {volumeIcon}
              </ControlButton>
              <button
                ref={volumeButton}
                type="button"
                aria-label={volumeOpen ? "音量調整を閉じる" : "音量調整を開く"}
                aria-expanded={volumeOpen}
                aria-controls={volumePanelId}
                onClick={() => setVolumeOpen((open) => !open)}
                className="hidden h-11 w-6 shrink-0 cursor-pointer place-items-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white not-pointer-fine:grid any-pointer-coarse:grid md:h-12"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
                  <path d={volumeOpen ? "m6 9 6 6 6-6" : "m6 15 6-6 6 6"} />
                </svg>
              </button>
              <div
                id={volumePanelId}
                className={`absolute bottom-full left-0 z-20 h-11 w-14 rounded bg-black/75 md:pointer-fine:static md:pointer-fine:h-12 md:pointer-fine:w-12 md:pointer-fine:bg-transparent ${volumeOpen ? "block" : "hidden pointer-fine:not-any-pointer-coarse:group-has-[:focus-visible]/volume:block pointer-fine:not-any-pointer-coarse:group-hover/volume:block"}`}
              >
                <div className="relative mx-2 h-full has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-white md:pointer-fine:mx-0">
                  <input
                    type="range"
                    aria-label="音量"
                    min={0}
                    max={100}
                    value={volumePercent}
                    onChange={(event) => changeVolume(event.currentTarget.valueAsNumber / 100)}
                    className="absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0"
                  />
                  <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 bg-white/20" />
                  <div
                    aria-hidden="true"
                    style={{ width: `${volumePercent}%` }}
                    className="pointer-events-none absolute top-1/2 left-0 h-[3px] -translate-y-1/2 bg-white"
                  >
                    <span className="absolute top-1/2 right-0 size-3 translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <ControlButton label={muteLabel} onClick={toggleMute} small>
              {volumeIcon}
            </ControlButton>
          )}
          <span className="min-w-0 flex-1 truncate whitespace-nowrap text-xs md:px-[5px] md:text-sm">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>
          <ControlButton label={fullscreen ? "全画面を終了" : "全画面"} onClick={toggleFullscreen} disabled={!src}>
            {fullscreen ? (
              <path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z" />
            ) : (
              <path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" />
            )}
          </ControlButton>
        </div>
      </div>
    </fieldset>
  );
}
