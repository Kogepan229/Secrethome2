import { Suspense } from "react";
import { ContentsGridHeader } from "@/components/ContentsGridHeader";
import { ContentsList } from "@/features/room/common/components/ContentsList";
import { PageSelector } from "@/features/room/common/components/PageSelector";
import {
  CONTENTS_NUM_PER_PAGE,
  getAvailableContentsCount,
  getCurrentPageIndex,
  getFilterTagNames,
  getSpecifiedTags,
} from "@/features/room/common/utils/contents";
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
  const [count, tagNames] = await Promise.all([getAvailableContentsCount(roomId, tagIds), getFilterTagNames(roomId, tagIds)]);
  const totalPageNum = Math.max(1, Math.ceil(count / CONTENTS_NUM_PER_PAGE));
  const currentPage = Math.min(getCurrentPageIndex(query), totalPageNum);
  const pagination = (
    <PageSelector tagIds={tagIds} baseURL={`/${roomId}/contents`} currentPageIndex={currentPage} totalPageNum={totalPageNum} />
  );

  return (
    <div className="mx-[5%] mb-10">
      {tagNames.length > 0 && (
        <div className="mb-2">
          <ContentsGridHeader title={tagNames.join(", ")} />
        </div>
      )}
      {pagination}
      <Suspense>
        <ContentsList roomId={roomId} tagIds={tagIds} page={currentPage} />
      </Suspense>
      {pagination}
    </div>
  );
}
