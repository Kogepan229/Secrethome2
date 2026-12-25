import { notFound } from "next/navigation";
import { TagGroupForm } from "@/features/room/tag/components/TagGroupForm";
import { getTagGroup } from "@/features/room/tag/utils/tag";

export default async function EditTagGroupPage({ params }: PageProps<"/[roomId]/manager/tags/[tagGroupId]/edit">) {
  const { roomId, tagGroupId } = await params;
  const tagGroup = await getTagGroup(roomId, tagGroupId);

  if (!tagGroup) notFound();

  return (
    <main>
      <TagGroupForm
        initialValue={tagGroup}
        roomId={roomId}
        backText="戻る"
        backUrl={`/${encodeURIComponent(roomId)}/manager/tags?${new URLSearchParams({ id: tagGroupId })}`}
        submitText="更新"
        successMessage="更新しました"
      />
    </main>
  );
}
