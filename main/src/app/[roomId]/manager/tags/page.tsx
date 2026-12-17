import { desc, eq, getTableColumns } from "drizzle-orm";
import Link from "next/link";
import { buttonStyle } from "@/components/BasicButton";
import { db } from "@/db/db";
import { contentTagsTable, tagGroupsTable, tagsTable } from "@/db/schema";
import { TagCreateForm } from "@/features/room/tag/components/TagCreateForm";
import { CreateTagGroupPageButton } from "./CreateTagGroupPageButton";
import { TagManagerTagItem } from "./TagManagerTagItem";

function TagGroupItem({
  roomId,
  id,
  name,
  description,
  selected,
}: {
  roomId: string;
  id: string;
  name: string;
  description: string | null;
  selected: boolean;
}) {
  return (
    <div
      className="hover:bg-hover-gray active:bg-active-gray [div+&]:border-t [div+&]:border-t-border-light-gray data-[selected=true]:bg-active-gray"
      data-selected={selected}
    >
      <Link href={`/${roomId}/manager/tags?id=${id}`}>
        <div className="p-2">
          <span className="block font-bold text-black-primary">{name}</span>
          <span className="block h-4 mt-1 leading-4 text-sm text-disabled-gray">{description}</span>
        </div>
      </Link>
    </div>
  );
}

async function TagList({ tagGroupId }: { tagGroupId: string }) {
  const countQuery = db.$count(contentTagsTable, eq(contentTagsTable.tagId, tagsTable.id));
  const tags = await db
    .select({
      ...getTableColumns(tagsTable),
      count: countQuery,
    })
    .from(tagsTable)
    .where(eq(tagsTable.groupId, tagGroupId))
    .orderBy(desc(countQuery), tagsTable.name);

  const tagElements = tags.map((tag) => {
    return <TagManagerTagItem tag={tag} key={tag.id} />;
  });

  return <div>{tagElements}</div>;
}

function TagGroupInfo({ tagGroup }: { tagGroup: typeof tagGroupsTable.$inferSelect | undefined }) {
  if (tagGroup === undefined) return null;

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h2 className="my-1 text-primary text-lg font-bold">タググループ情報</h2>
        <Link
          href={`/${encodeURIComponent(tagGroup.roomId)}/manager/tags/${encodeURIComponent(tagGroup.id)}/edit`}
          className={buttonStyle({ class: "inline-flex items-center px-3" })}
        >
          編集
        </Link>
      </div>
      <span>{tagGroup.name}</span>
      <span>{tagGroup.description}</span>
      <span className="block my-1 text-primary text-lg font-bold">タグ追加</span>
      <TagCreateForm tagGroupId={tagGroup.id} />
      <span className="block my-1 text-primary text-lg font-bold">タグリスト</span>
      <TagList tagGroupId={tagGroup.id} />
    </>
  );
}

export default async function TagsManagerPage({
  params,
  searchParams,
}: {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<{ id?: string | string[] }>;
}) {
  const { roomId } = await params;
  const { id } = await searchParams;

  const tagGroups = await db.select().from(tagGroupsTable).where(eq(tagGroupsTable.roomId, roomId)).orderBy(tagGroupsTable.order);

  const selectedGroup = tagGroups.find((group) => group.id === id) ?? tagGroups.at(0);

  const tagGroupElements = tagGroups.map((tagGroup) => (
    <TagGroupItem
      roomId={roomId}
      id={tagGroup.id}
      name={tagGroup.name}
      description={tagGroup.description}
      selected={tagGroup.id === selectedGroup?.id}
      key={tagGroup.id}
    />
  ));

  return (
    <main className="flex flex-col w-full h-[calc(100vh-var(--h-header))] grow basis-0 px-5 py-12">
      <div className="flex grow basis-0 overflow-y-hidden gap-5">
        <div className="flex flex-col grow basis-0 w-full">
          <span className="block my-1 text-primary text-lg font-bold">タググループリスト</span>
          <CreateTagGroupPageButton roomId={roomId} />
          <div className="w-full border rounded-sm border-border-light-gray overflow-y-auto">{tagGroupElements}</div>
        </div>
        <div className="flex flex-col grow basis-0 w-full">
          <TagGroupInfo tagGroup={selectedGroup} />
        </div>
      </div>
    </main>
  );
}
