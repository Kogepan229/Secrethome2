import Image from "next/image";
import Link from "next/link";
import { getThumbnailUrl } from "@/utils/urls";
import type { ContentSchema, TagSchema } from "../schema";

export function ContentPanel({ content, tags }: { content: ContentSchema; tags: TagSchema[] }) {
  const contentsLink = `/${content.roomId}/contents`;
  const tagsByGroup = new Map<string, TagSchema[]>();
  for (const tag of tags) {
    const group = tagsByGroup.get(tag.groupId);
    if (group) group.push(tag);
    else tagsByGroup.set(tag.groupId, [tag]);
  }

  return (
    <article className="relative h-full rounded-sm border border-border-gray hover:shadow-md motion-safe:transition-[translate,box-shadow] motion-safe:duration-200 motion-safe:hover:-translate-y-1">
      <Link href={`${contentsLink}/${content.id}`} className="block after:absolute after:inset-0 after:rounded-sm">
        <div className="relative aspect-video bg-hover-gray">
          {content.thumbnailId && (
            <Image
              src={getThumbnailUrl(content.thumbnailId)}
              alt=""
              unoptimized
              fill
              sizes="(max-width: 640px) 100vw, (max-width: 768px) 50vw, (max-width: 1024px) 33vw, 25vw"
              className="object-cover"
            />
          )}
        </div>
        <div className="wrap-break-word px-2 py-1 font-bold text-black-primary">{content.title}</div>
      </Link>
      {tagsByGroup.size > 0 && (
        <div className="flex flex-col gap-1 px-2 pb-2">
          {Array.from(tagsByGroup, ([groupId, groupTags]) => (
            <div className="flex flex-wrap gap-1" key={groupId}>
              {groupTags.map((tag) => (
                <Link
                  key={tag.id}
                  href={`${contentsLink}?${new URLSearchParams({ tags: tag.id })}`}
                  className="relative z-10 rounded-md border border-border-gray px-1.5 py-0.5 text-sm shadow hover:bg-hover-gray"
                >
                  {tag.name}
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
