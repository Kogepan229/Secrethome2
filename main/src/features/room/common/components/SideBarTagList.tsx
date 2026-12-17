import Link from "next/link";
import type { TagWithCountSchema } from "../schema";

export type SideBarTag = Pick<TagWithCountSchema, "id" | "name" | "count">;

function SideBarTagItem({ roomId, tag }: { roomId: string; tag: SideBarTag }) {
  return (
    <Link
      className="mx-1.5 flex min-h-11 items-center gap-2 rounded-md px-2.5 text-sm transition-colors hover:bg-hover-gray active:bg-active-gray md:min-h-9"
      href={`/${roomId}/contents?tags=${tag.id}`}
    >
      <span className="min-w-0 grow wrap-break-word">{tag.name}</span>
      <span className="min-w-7.5 rounded-sm border border-border-primary px-1 text-center text-sm text-primary">{tag.count}</span>
    </Link>
  );
}

export function SideBarTagList({ roomId, groupName, tags }: { roomId: string; groupName: string; tags: SideBarTag[] }) {
  return (
    <details open className="group/tags pb-1 [&+&]:border-t [&+&]:border-border-light-gray">
      <summary className="flex min-h-11 cursor-pointer list-none select-none items-center gap-1.5 wrap-break-word px-2.5 py-2 text-sm font-bold tracking-wide text-primary md:min-h-10 [&::-webkit-details-marker]:hidden">
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-3.5 shrink-0 transition-transform duration-150 group-open/tags:rotate-90"
        >
          <path d="m6 4 4 4-4 4" />
        </svg>
        <span className="min-w-0">{groupName}</span>
      </summary>
      {tags.map((tag) => (
        <SideBarTagItem key={tag.id} roomId={roomId} tag={tag} />
      ))}
    </details>
  );
}
