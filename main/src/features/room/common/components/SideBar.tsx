import { and, count, desc, eq } from "drizzle-orm";
import { db } from "@/db/db";
import { contentsTable, contentTagsTable, tagGroupsTable, tagsTable } from "@/db/schema";
import { SideBarPanel } from "./SideBarPanel";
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

  if (rows.length === 0) return null;

  const groups = new Map<string, { name: string; tags: SideBarTag[] }>();
  for (const { groupId, groupName, ...tag } of rows) {
    const group = groups.get(groupId);
    if (group) {
      group.tags.push(tag);
    } else {
      groups.set(groupId, { name: groupName, tags: [tag] });
    }
  }

  return (
    <SideBarPanel>
      {Array.from(groups, ([id, group]) => (
        <SideBarTagList key={id} roomId={roomId} groupName={group.name} tags={group.tags} />
      ))}
    </SideBarPanel>
  );
}
