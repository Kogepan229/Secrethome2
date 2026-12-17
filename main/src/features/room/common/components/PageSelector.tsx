import Link from "next/link";
import { buttonStyle } from "@/components/BasicButton";

export function PageSelector({
  tagIds,
  baseURL,
  currentPageIndex,
  totalPageNum,
}: {
  tagIds: string[];
  baseURL: string;
  currentPageIndex: number;
  totalPageNum: number;
}) {
  if (totalPageNum <= 1) return null;
  let pageNums: number[];
  if (totalPageNum <= 5) {
    pageNums = Array.from({ length: totalPageNum }, (_, index) => index + 1);
  } else if (currentPageIndex <= 2) {
    pageNums = [1, 2, 3, totalPageNum - 1, totalPageNum];
  } else if (currentPageIndex >= totalPageNum - 1) {
    pageNums = [1, 2, totalPageNum - 2, totalPageNum - 1, totalPageNum];
  } else {
    pageNums = [1, currentPageIndex - 1, currentPageIndex, currentPageIndex + 1, totalPageNum];
  }

  return (
    <nav aria-label="コンテンツ一覧のページ" className="flex flex-wrap justify-center gap-1.5">
      {pageNums.map((number) => {
        const params = new URLSearchParams();
        for (const tagId of tagIds) params.append("tags", tagId);
        if (number !== 1) params.set("page", number.toString());
        const search = params.toString();
        const selected = currentPageIndex === number;
        return (
          <Link
            href={search ? `${baseURL}?${search}` : baseURL}
            key={number}
            aria-current={selected ? "page" : undefined}
            aria-label={`${number} ページ`}
            className={buttonStyle({
              class: "flex h-11 min-w-11 px-2 text-base tabular-nums md:h-10 md:min-w-10",
              color: selected ? "primary" : "lightPrimary",
            })}
          >
            {number}
          </Link>
        );
      })}
    </nav>
  );
}
