import { getMediaAssetUrl } from "@/utils/urls";

export function getVideoUrl(assetId: string) {
  return `${process.env.NEXT_PUBLIC_FILES_URL}/video/${assetId}/hls/playlist.m3u8`;
}

export function getVideoPlaybackUrl(video: { assetId: string; playbackMode: "hls" | "direct"; storageKey: string }) {
  return video.playbackMode === "hls" ? getVideoUrl(video.assetId) : getMediaAssetUrl(video.storageKey);
}

export function getOriginalVideoUrl(storageKey: string) {
  return getMediaAssetUrl(storageKey);
}
