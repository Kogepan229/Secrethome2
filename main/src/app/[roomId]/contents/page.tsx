import { ContentsGridHeader } from "@/components/ContentsGridHeader";
import { ContentsList } from "@/features/room/common/components/ContentsList";
import { PageSelector } from "@/features/room/common/components/PageSelector";
import { getCurrentPageIndex, getSpecifiedTags } from "@/features/room/common/utils/contents";
import { getContentsPage } from "@/features/room/common/utils/contentsApi";
import type { SearchParams } from "@/utils/searchParams";

export default async function RoomPage({
  params,
  searchParams,
}: {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ roomId }, query] = await Promise.all([params, searchParams]);
  const tagIds = getSpecifiedTags(query);
  const { items, filterTagNames, currentPage, totalPages } = await getContentsPage(roomId, tagIds, getCurrentPageIndex(query));
  const pagination = (
    <PageSelector tagIds={tagIds} baseURL={`/${roomId}/contents`} currentPageIndex={currentPage} totalPageNum={totalPages} />
  );

  return (
    <div className="mx-[5%] mb-10">
      {filterTagNames.length > 0 && (
        <div className="mb-2">
          <ContentsGridHeader title={filterTagNames.join(", ")} />
        </div>
      )}
      {pagination}
      <ContentsList contents={items} />
      {pagination}
    </div>
  );
}
