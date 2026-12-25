"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { startTransition, useOptimistic } from "react";
import type { TagWithCountSchema } from "../schema";
import { RoomMenu } from "./RoomMenu";

type SideBarTag = Pick<TagWithCountSchema, "id" | "name" | "count">;

export type SideBarTagGroup = { id: string; name: string; tags: SideBarTag[] };

function TagGroup({ name, children }: { name: string; children: React.ReactNode }) {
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
        <span className="min-w-0">{name}</span>
      </summary>
      {children}
    </details>
  );
}

export function SideBarTagList({ roomId, groups }: { roomId: string; groups: SideBarTagGroup[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const contentsPath = `/${roomId}/contents`;
  const tagIds = pathname === contentsPath ? Array.from(new Set(searchParams.getAll("tags").filter(Boolean))) : [];
  const [selectedTagIds, setSelectedTagIds] = useOptimistic(tagIds);

  const tagLists = groups.map(({ id, name, tags }) => (
    <TagGroup key={id} name={name}>
      {tags.map((tag) => {
        const selected = selectedTagIds.includes(tag.id);
        const nextTagIds = selected ? selectedTagIds.filter((tagId) => tagId !== tag.id) : [...selectedTagIds, tag.id];
        const params = new URLSearchParams();
        for (const tagId of nextTagIds) params.append("tags", tagId);
        const href = params.size > 0 ? `${contentsPath}?${params}` : contentsPath;

        return (
          <Link
            key={tag.id}
            className="mx-1.5 flex min-h-11 items-center gap-2 rounded-md px-2.5 text-sm transition-colors hover:bg-hover-gray active:bg-active-gray data-[selected=true]:bg-hover-gray data-[selected=true]:font-bold md:min-h-9"
            data-selected={selected}
            href={href}
            prefetch={false}
            onNavigate={(event) => {
              event.preventDefault();
              startTransition(() => {
                setSelectedTagIds(nextTagIds);
                router.push(href);
              });
            }}
          >
            <span className="grid size-4 shrink-0 place-items-center rounded-sm border border-border-primary text-primary">
              {selected && (
                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5">
                  <path d="m3 8 3 3 7-7" />
                </svg>
              )}
            </span>
            <span className="min-w-0 grow wrap-break-word">
              {tag.name}
              {selected && <span className="sr-only">（選択中・押すと解除）</span>}
            </span>
            <span className="min-w-7.5 rounded-sm border border-border-primary px-1 text-center text-sm text-primary">{tag.count}</span>
          </Link>
        );
      })}
    </TagGroup>
  ));

  return (
    <>
      {groups.length > 0 && (
        <nav aria-label="タグ一覧" className="hidden w-50 shrink-0 md:block">
          <div className="h-10 bg-primary text-center font-bold leading-10 tracking-wide text-white-primary">タグ一覧</div>
          <div className="border-r border-b border-border-light-gray py-1">{tagLists}</div>
        </nav>
      )}
      <RoomMenu roomId={roomId}>
        {groups.length > 0 ? tagLists : <p className="px-4 py-3 text-sm text-disabled-gray">タグはありません</p>}
      </RoomMenu>
    </>
  );
}
