import { ContentsGridHeader } from "@/components/ContentsGridHeader";
import { FormContainer } from "@/components/form/FormContainer";
import { getRoomType } from "@/features/room/common/utils/rooms";
import { ImageUploadForm } from "@/features/room/image/components/ImageUploadForm";
import { getTagGroupsInRoom } from "@/features/room/tag/utils/tag";
import { VideoUploadForm } from "@/features/room/video/components/VideoUploadForm";

export default async function UploadContentPage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  const roomType = await getRoomType(roomId);
  const tagGroups = getTagGroupsInRoom(roomId);

  if (roomType === "video") {
    return (
      <main>
        <FormContainer>
          <ContentsGridHeader title="動画アップロード" />
          <VideoUploadForm roomId={(await params).roomId} tagGroups={tagGroups} />
        </FormContainer>
      </main>
    );
  }

  if (roomType === "image") {
    return (
      <main>
        <FormContainer className="max-w-6xl">
          <ContentsGridHeader title="画像アップロード" />
          <ImageUploadForm roomId={(await params).roomId} tagGroups={tagGroups} />
        </FormContainer>
      </main>
    );
  }

  return <p className="my-16 text-center text-disabled-gray">ルームが存在しません</p>;
}
