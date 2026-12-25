import { ContentsGridHeader } from "@/components/ContentsGridHeader";
import { FormContainer } from "@/components/form/FormContainer";
import { getContentForEdit } from "@/features/room/common/utils/contentsApi";
import { ImageUpdateForm } from "@/features/room/image/components/ImageUpdateForm";
import { getTagGroupsInRoom } from "@/features/room/tag/utils/tag";
import { VideoUpdateForm } from "@/features/room/video/components/VideoUpdateForm";
import { getMediaAssetUrl } from "@/utils/urls";

export default async function UpdatePage({ params }: PageProps<"/[roomId]/manager/update/[contentId]">) {
  const { roomId, contentId } = await params;
  const tagGroups = getTagGroupsInRoom(roomId);
  const content = await getContentForEdit(roomId, contentId);

  if (!content) {
    return <p className="my-16 text-center text-disabled-gray">コンテンツが存在しません</p>;
  }

  const { roomType, tags, video } = content;

  if (roomType === "image") {
    const images = content.images.map(({ assetId, name, storageKey }) => ({ assetId, name, previewUrl: getMediaAssetUrl(storageKey) }));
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
