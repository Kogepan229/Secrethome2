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

export async function getContentsPage(roomId: string, tagIds: string[], page: number): Promise<ContentsPage> {
  const backendUrl = process.env.BACKEND_INTERNAL_URL ?? "http://127.0.0.1:20080";
  const url = new URL(`/internal/rooms/${encodeURIComponent(roomId)}/contents`, backendUrl);
  url.searchParams.set("page", page.toString());
  for (const tagId of tagIds) url.searchParams.append("tags", tagId);

  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Failed to load contents page (HTTP ${response.status})`);
  }

  return response.json();
}
