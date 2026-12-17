import { and, count, desc, eq } from "drizzle-orm";
import { db } from "@/db/db";
import { contentsTable, contentTagsTable, tagGroupsTable, tagsTable } from "@/db/schema";
import { RoomMenu } from "./RoomMenu";
import { type SideBarTag, SideBarTagList } from "./SideBarTagList";

export async function SideBar({ roomId }: { roomId: string }) {
  const tagCount = count(contentsTable.id);
  const rows = await db
    .select({
      groupId: tagGroupsTable.id,
      groupName: tagGroupsTable.name,
      id: tagsTable.id,
      name: tagsTable.name,
      count: tagCount,
    })
    .from(tagGroupsTable)
    .innerJoin(tagsTable, eq(tagsTable.groupId, tagGroupsTable.id))
    .leftJoin(contentTagsTable, eq(contentTagsTable.tagId, tagsTable.id))
    .leftJoin(
      contentsTable,
      and(eq(contentsTable.id, contentTagsTable.contentId), eq(contentsTable.roomId, roomId), eq(contentsTable.status, "available")),
    )
    .where(eq(tagGroupsTable.roomId, roomId))
    .groupBy(tagGroupsTable.id, tagsTable.id)
    .orderBy(tagGroupsTable.order, desc(tagCount), tagsTable.name, tagsTable.id);

  const groups = new Map<string, { name: string; tags: SideBarTag[] }>();
  for (const { groupId, groupName, ...tag } of rows) {
    const group = groups.get(groupId);
    if (group) {
      group.tags.push(tag);
    } else {
      groups.set(groupId, { name: groupName, tags: [tag] });
    }
  }

  const tagLists = Array.from(groups, ([id, group]) => (
    <SideBarTagList key={id} roomId={roomId} groupName={group.name} tags={group.tags} />
  ));

  return (
    <>
      {tagLists.length > 0 && (
        <nav aria-label="タグ一覧" className="hidden w-50 shrink-0 md:block">
          <div className="h-10 bg-primary text-center font-bold leading-10 tracking-wide text-white-primary">タグ一覧</div>
          <div className="border-r border-b border-border-light-gray py-1">{tagLists}</div>
        </nav>
      )}
      <RoomMenu roomId={roomId}>
        {tagLists.length > 0 ? tagLists : <p className="px-4 py-3 text-sm text-disabled-gray">タグはありません</p>}
      </RoomMenu>
    </>
  );
}
