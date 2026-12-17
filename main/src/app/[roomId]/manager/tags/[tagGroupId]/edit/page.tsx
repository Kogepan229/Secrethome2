import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db/db";
import { tagGroupsTable } from "@/db/schema";
import { TagGroupForm } from "@/features/room/tag/components/TagGroupForm";

export default async function EditTagGroupPage({ params }: PageProps<"/[roomId]/manager/tags/[tagGroupId]/edit">) {
  const { roomId, tagGroupId } = await params;
  const [tagGroup] = await db
    .select({ id: tagGroupsTable.id, roomId: tagGroupsTable.roomId, name: tagGroupsTable.name, description: tagGroupsTable.description })
    .from(tagGroupsTable)
    .where(and(eq(tagGroupsTable.id, tagGroupId), eq(tagGroupsTable.roomId, roomId)))
    .limit(1);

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
