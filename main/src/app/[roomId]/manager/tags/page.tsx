import { desc, eq, getTableColumns } from "drizzle-orm";
import Link from "next/link";
import { buttonStyle } from "@/components/BasicButton";
import { db } from "@/db/db";
import { contentTagsTable, tagGroupsTable, tagsTable } from "@/db/schema";
import { TagCreateForm } from "@/features/room/tag/components/TagCreateForm";
import { CreateTagGroupPageButton } from "./CreateTagGroupPageButton";
import { TagManagerTagItem } from "./TagManagerTagItem";

const sectionTitleClass = "text-lg font-bold tracking-wide text-primary";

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
      className="transition-colors hover:bg-hover-gray active:bg-active-gray [div+&]:border-t [div+&]:border-t-border-light-gray data-[selected=true]:bg-hover-gray data-[selected=true]:shadow-[inset_3px_0_0_#1ca1b6]"
      data-selected={selected}
    >
      <Link href={`/${roomId}/manager/tags?id=${id}`}>
        <div className="px-4 py-2.5">
          <span className="block font-bold text-black-primary">{name}</span>
          <span className="mt-0.5 block h-5 truncate text-sm leading-5 text-disabled-gray">{description}</span>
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

  return (
    <div className="min-h-0 overflow-y-auto rounded-lg border border-border-light-gray bg-white py-1 shadow-sm">
      {tagElements.length > 0 ? tagElements : <p className="px-4 py-3 text-sm text-disabled-gray">タグはありません</p>}
    </div>
  );
}

function TagGroupInfo({ tagGroup }: { tagGroup: typeof tagGroupsTable.$inferSelect | undefined }) {
  if (tagGroup === undefined) return null;

  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className={sectionTitleClass}>タググループ情報</h2>
        <Link
          href={`/${encodeURIComponent(tagGroup.roomId)}/manager/tags/${encodeURIComponent(tagGroup.id)}/edit`}
          className={buttonStyle()}
        >
          編集
        </Link>
      </div>
      <div className="rounded-lg border border-border-light-gray bg-white px-4 py-3 shadow-sm">
        <p className="font-bold text-black-primary">{tagGroup.name}</p>
        {tagGroup.description && <p className="mt-1 text-sm text-disabled-gray">{tagGroup.description}</p>}
      </div>
      <h2 className={`${sectionTitleClass} mt-6 mb-2`}>タグ追加</h2>
      <TagCreateForm tagGroupId={tagGroup.id} />
      <h2 className={`${sectionTitleClass} mt-6 mb-2`}>タグリスト</h2>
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
      <div className="flex grow basis-0 overflow-y-hidden gap-8">
        <div className="flex flex-col grow basis-0 w-full">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className={sectionTitleClass}>タググループリスト</h2>
            <CreateTagGroupPageButton roomId={roomId} />
          </div>
          <div className="w-full overflow-y-auto rounded-lg border border-border-light-gray bg-white shadow-sm">{tagGroupElements}</div>
        </div>
        <div className="flex flex-col grow basis-0 w-full">
          <TagGroupInfo tagGroup={selectedGroup} />
        </div>
      </div>
    </main>
  );
}
