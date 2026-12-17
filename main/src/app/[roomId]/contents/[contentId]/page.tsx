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
    return <div>コンテンツが存在しません</div>;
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
              <img src={image.previewUrl} alt={image.name} loading="lazy" className="h-auto max-w-full" />
            </li>
          ))}
        </ul>
      )}
      {video && (
        <>
          <VideoPlayer src={getVideoPlaybackUrl(video)} playbackMode={video.playbackMode} originalUrl={originalUrl} label={content.title} />
          <a className="mt-1 inline-flex min-h-11 items-center text-cyan-700 underline" href={originalUrl} download={video.originalName}>
            元動画をダウンロード
          </a>
        </>
      )}
      {!isImageRoom && !video && <div>ビデオが存在しません</div>}
      <div>
        <div className="mt-1 flex items-start justify-between gap-3">
          <h1 className="min-w-0 wrap-break-word text-2xl font-bold text-black-primary">{content.title}</h1>
          <Link
            href={`/${roomId}/manager/update/${contentId}`}
            className={buttonStyle({ class: "inline-flex h-11 min-w-15 shrink-0 items-center justify-center" })}
          >
            更新
          </Link>
        </div>
        <div className="mt-2 rounded-md bg-gray-200/60 p-2 wrap-break-word [&>a]:text-cyan-700">
          <Linkify options={{ nl2br: true, target: "_blank" }}>{content.description}</Linkify>
        </div>
      </div>
    </div>
  );
}
