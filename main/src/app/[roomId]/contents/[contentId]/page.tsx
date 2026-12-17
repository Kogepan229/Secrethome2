import { and, eq } from "drizzle-orm";
import Linkify from "linkify-react";
import Link from "next/link";
import { buttonStyle } from "@/components/BasicButton";
import { db } from "@/db/db";
import { contentsTable } from "@/db/schema";
import { getRoomType } from "@/features/room/common/utils/rooms";
import { getContentImages } from "@/features/room/image/utils/imageContent";
import { VideoPlayer } from "@/features/room/video/components/VideoPlayer";
import { getVideoInfo } from "@/features/room/video/utils/videoContent";
import { getOriginalVideoUrl, getVideoPlaybackUrl } from "@/features/room/video/utils/videoUrl";

export default async function ContentPage({ params }: PageProps<"/[roomId]/contents/[contentId]">) {
  const { roomId, contentId } = await params;
  const content = (
    await db
      .select()
      .from(contentsTable)
      .where(and(eq(contentsTable.id, contentId), eq(contentsTable.status, "available")))
  ).at(0);

  if (!content || content.roomId !== roomId) {
    return <p className="my-16 text-center text-disabled-gray">コンテンツが存在しません</p>;
  }

  const isImageRoom = (await getRoomType(roomId)) === "image";
  const images = isImageRoom ? await getContentImages(contentId) : [];
  const video = isImageRoom ? null : await getVideoInfo(contentId);
  const originalUrl = video ? getOriginalVideoUrl(video.storageKey) : undefined;

  return (
    <div className="mx-auto mb-10 w-[90%] max-w-220">
      {isImageRoom && (
        <ul className="flex flex-col items-center gap-4">
          {images.map((image) => (
            <li key={image.assetId} className="max-w-full">
              <img src={image.previewUrl} alt={image.name} loading="lazy" className="h-auto max-w-full rounded-md shadow-sm" />
            </li>
          ))}
        </ul>
      )}
      {video && (
        <>
          <div className="overflow-hidden rounded-lg shadow-md shadow-black/10">
            <VideoPlayer
              src={getVideoPlaybackUrl(video)}
              playbackMode={video.playbackMode}
              originalUrl={originalUrl}
              label={content.title}
            />
          </div>
          <a
            className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm text-cyan-700 underline-offset-4 hover:underline"
            href={originalUrl}
            download={video.originalName}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-4"
            >
              <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14" />
            </svg>
            元動画をダウンロード
          </a>
        </>
      )}
      {!isImageRoom && !video && <p className="my-16 text-center text-disabled-gray">ビデオが存在しません</p>}
      <div>
        <div className={`flex items-start justify-between gap-3 ${isImageRoom ? "mt-6" : "mt-1"}`}>
          <h1 className="min-w-0 wrap-break-word pt-1.5 text-2xl font-bold leading-snug text-black-primary">{content.title}</h1>
          <Link
            href={`/${roomId}/manager/update/${contentId}`}
            className={buttonStyle({ class: "inline-flex h-11 min-w-15 shrink-0 items-center justify-center" })}
          >
            更新
          </Link>
        </div>
        <div className="mt-3 rounded-lg bg-gray-100 px-4 py-3 leading-relaxed wrap-break-word empty:hidden [&>a]:text-cyan-700 [&>a]:underline-offset-4 [&>a:hover]:underline">
          <Linkify options={{ nl2br: true, target: "_blank" }}>{content.description}</Linkify>
        </div>
      </div>
    </div>
  );
}
