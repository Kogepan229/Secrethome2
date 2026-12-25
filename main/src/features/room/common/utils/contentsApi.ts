import "server-only";
import { internalApi, optionalInternalApi } from "@/utils/internalApi";
import type { TagSchema } from "../schema";

type ContentCardTag = {
  id: string;
  groupId: string;
  name: string;
};

export type ContentCard = {
  id: string;
  roomId: string;
  title: string;
  thumbnailId: string | null;
  tags: ContentCardTag[];
};

type ContentsPage = {
  currentPage: number;
  totalPages: number;
  filterTagNames: string[];
  items: ContentCard[];
};

type ContentDetail = {
  title: string;
  description: string | null;
  roomType: "image" | "video";
  images: { assetId: string; name: string; storageKey: string }[];
  video: { originalName: string; storageKey: string } | null;
};

export type SideBarTagGroup = {
  id: string;
  name: string;
  tags: { id: string; name: string; count: number }[];
};

function contentsPath(roomId: string) {
  return `/rooms/${encodeURIComponent(roomId)}/contents`;
}

export function getContentsPage(roomId: string, tagIds: string[], page: number) {
  const params = new URLSearchParams({ page: page.toString() });
  for (const tagId of tagIds) params.append("tags", tagId);
  return internalApi<ContentsPage>(`${contentsPath(roomId)}?${params}`);
}

export function getSideBarTagGroups(roomId: string) {
  return internalApi<SideBarTagGroup[]>(`${contentsPath(roomId)}/tag-counts`);
}

export function getContentDetail(roomId: string, contentId: string) {
  return optionalInternalApi<ContentDetail>(`${contentsPath(roomId)}/detail/${encodeURIComponent(contentId)}`);
}

export function getContentForEdit(roomId: string, contentId: string) {
  return optionalInternalApi<ContentDetail & { thumbnailId: string | null; tags: TagSchema[] }>(
    `${contentsPath(roomId)}/detail/${encodeURIComponent(contentId)}?edit=true`,
  );
}
