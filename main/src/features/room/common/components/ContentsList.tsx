import type { TagSchema } from "../schema";
import { getAvailableContents, getTagsForContents } from "../utils/contents";
import { ContentPanel } from "./ContentPanel";

export async function ContentsList({ roomId, tagIds, page }: { roomId: string; tagIds: string[]; page: number }) {
  const contents = await getAvailableContents(roomId, tagIds, page);
  if (contents.length === 0) return <p className="my-10 text-center text-disabled-gray">コンテンツが見つかりません</p>;

  const tagsByContent = new Map<string, TagSchema[]>();
  const rows = await getTagsForContents(
    roomId,
    contents.map((content) => content.id),
  );
  for (const { contentId, tag } of rows) {
    const tags = tagsByContent.get(contentId);
    if (tags) tags.push(tag);
    else tagsByContent.set(contentId, [tag]);
  }

  return (
    <div className="my-1 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
      {contents.map((content) => (
        <ContentPanel key={content.id} content={content} tags={tagsByContent.get(content.id) ?? []} />
      ))}
    </div>
  );
}
