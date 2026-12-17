import { ContentsGridHeader } from "@/components/ContentsGridHeader";
import { FormContainer } from "@/components/form/FormContainer";
import { getContent } from "@/features/room/common/utils/contents";
import { getRoomType } from "@/features/room/common/utils/rooms";
import { ImageUpdateForm } from "@/features/room/image/components/ImageUpdateForm";
import { getContentImages } from "@/features/room/image/utils/imageContent";
import { getContentTags, getTagGroupsInRoom } from "@/features/room/tag/utils/tag";
import { VideoUpdateForm } from "@/features/room/video/components/VideoUpdateForm";
import { getVideoInfo } from "@/features/room/video/utils/videoContent";

export default async function UpdatePage({ params }: PageProps<"/[roomId]/manager/update/[contentId]">) {
  const { roomId, contentId } = await params;
  const tagGroups = getTagGroupsInRoom(roomId);
  const content = await getContent(contentId);

  if (!content || content.roomId !== roomId) {
    return <p className="my-16 text-center text-disabled-gray">コンテンツが存在しません</p>;
  }

  const roomType = await getRoomType(roomId);
  const tags = await getContentTags(contentId);

  if (roomType === "image") {
    const images = await getContentImages(contentId);
    return (
      <main>
        <FormContainer className="max-w-6xl">
          <ContentsGridHeader title="画像 - 編集" />
          <ImageUpdateForm
            roomId={roomId}
            initialValue={{ id: contentId, title: content.title, description: content.description }}
            initialImages={images}
            initialTags={tags}
            tagGroups={tagGroups}
          />
        </FormContainer>
      </main>
    );
  }

  if (roomType !== "video") {
    return <p className="my-16 text-center text-disabled-gray">ルームが存在しません</p>;
  }

  const video = await getVideoInfo(contentId);

  return (
    <main>
      <FormContainer>
        <ContentsGridHeader title="動画 - 編集" />
        <VideoUpdateForm
          roomId={roomId}
          initialValue={{
            id: contentId,
            title: content.title,
            description: content.description,
            videoId: video?.assetId ?? null,
            videoPlaybackMode: video?.playbackMode ?? null,
            videoStorageKey: video?.storageKey ?? null,
            thumbnailId: content.thumbnailId,
          }}
          initialTags={tags}
          tagGroups={tagGroups}
        />
      </FormContainer>
    </main>
  );
}
