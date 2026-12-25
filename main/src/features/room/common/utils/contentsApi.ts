import "server-only";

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

function getContentsUrl(roomId: string, suffix = "") {
  const backendUrl = process.env.BACKEND_INTERNAL_URL ?? "http://127.0.0.1:20080";
  return new URL(`/internal/rooms/${encodeURIComponent(roomId)}/contents${suffix}`, backendUrl);
}

async function fetchContents<T>(url: URL, notFound?: T): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  if (response.status === 404 && notFound !== undefined) return notFound;
  if (!response.ok) {
    throw new Error(`Failed to load ${url.pathname} (HTTP ${response.status})`);
  }

  return response.json();
}

export function getContentsPage(roomId: string, tagIds: string[], page: number) {
  const url = getContentsUrl(roomId);
  url.searchParams.set("page", page.toString());
  for (const tagId of tagIds) url.searchParams.append("tags", tagId);
  return fetchContents<ContentsPage>(url);
}

export function getSideBarTagGroups(roomId: string) {
  return fetchContents<SideBarTagGroup[]>(getContentsUrl(roomId, "/tag-counts"));
}

export function getContentDetail(roomId: string, contentId: string) {
  const url = getContentsUrl(roomId, `/detail/${encodeURIComponent(contentId)}`);
  return fetchContents<ContentDetail | null>(url, null);
}
