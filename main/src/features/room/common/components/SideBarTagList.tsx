import Link from "next/link";
import type { TagWithCountSchema } from "../schema";

export type SideBarTag = Pick<TagWithCountSchema, "id" | "name" | "count">;

function SideBarTagItem({ roomId, tag }: { roomId: string; tag: SideBarTag }) {
  return (
    <Link className="flex min-h-11 items-center gap-2 px-2.5 hover:bg-hover-gray md:min-h-10" href={`/${roomId}/contents?tags=${tag.id}`}>
      <span className="min-w-0 grow wrap-break-word">{tag.name}</span>
      <span className="min-w-7.5 rounded-sm border border-border-primary px-1 text-center text-sm text-primary">{tag.count}</span>
    </Link>
  );
}

export function SideBarTagList({ roomId, groupName, tags }: { roomId: string; groupName: string; tags: SideBarTag[] }) {
  return (
    <details open>
      <summary className="min-h-11 cursor-pointer select-none wrap-break-word px-2.5 py-2.5 font-bold text-primary md:min-h-10">
        {groupName}
      </summary>
      {tags.map((tag) => (
        <SideBarTagItem key={tag.id} roomId={roomId} tag={tag} />
      ))}
    </details>
  );
}
