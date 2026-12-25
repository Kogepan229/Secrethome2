import type { ContentCard } from "../utils/contentsApi";
import { ContentPanel } from "./ContentPanel";

export function ContentsList({ contents }: { contents: ContentCard[] }) {
  if (contents.length === 0) return <p className="my-10 text-center text-disabled-gray">コンテンツが見つかりません</p>;

  return (
    <div className="my-1 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
      {contents.map((content) => (
        <ContentPanel key={content.id} content={content} />
      ))}
    </div>
  );
}
