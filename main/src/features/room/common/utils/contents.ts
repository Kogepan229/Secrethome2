import { and, count, desc, eq, getTableColumns, inArray } from "drizzle-orm";
import { db } from "@/db/db";
import { contentsTable, contentTagsTable, tagGroupsTable, tagsTable } from "@/db/schema";
import type { SearchParams } from "@/utils/searchParams";

export const CONTENTS_NUM_PER_PAGE = 20;

export async function getContent(contentId: string) {
  return (
    await db
      .select()
      .from(contentsTable)
      .where(and(eq(contentsTable.id, contentId), eq(contentsTable.status, "available")))
  ).at(0);
}

function availableContentsFilter(roomId: string, tagIds: string[]) {
  const roomFilter = and(eq(contentsTable.roomId, roomId), eq(contentsTable.status, "available"));
  if (tagIds.length === 0) return roomFilter;

  // Each content and tag pair is unique, so the count matches only when every selected tag is present.
  const matchingContents = db
    .select({ id: contentTagsTable.contentId })
    .from(contentTagsTable)
    .innerJoin(tagsTable, eq(tagsTable.id, contentTagsTable.tagId))
    .innerJoin(tagGroupsTable, eq(tagGroupsTable.id, tagsTable.groupId))
    .where(and(eq(tagGroupsTable.roomId, roomId), inArray(contentTagsTable.tagId, tagIds)))
    .groupBy(contentTagsTable.contentId)
    .having(eq(count(), tagIds.length));

  return and(roomFilter, inArray(contentsTable.id, matchingContents));
}

export function getAvailableContentsCount(roomId: string, tagIds: string[]) {
  return db.$count(contentsTable, availableContentsFilter(roomId, tagIds));
}

export function getAvailableContents(roomId: string, tagIds: string[], page: number) {
  return db
    .select()
    .from(contentsTable)
    .where(availableContentsFilter(roomId, tagIds))
    .orderBy(desc(contentsTable.createdAt), desc(contentsTable.id))
    .limit(CONTENTS_NUM_PER_PAGE)
    .offset(CONTENTS_NUM_PER_PAGE * (page - 1));
}

export function getTagsForContents(roomId: string, contentIds: string[]) {
  return db
    .select({ contentId: contentTagsTable.contentId, tag: getTableColumns(tagsTable) })
    .from(contentTagsTable)
    .innerJoin(tagsTable, eq(tagsTable.id, contentTagsTable.tagId))
    .innerJoin(tagGroupsTable, eq(tagGroupsTable.id, tagsTable.groupId))
    .where(and(eq(tagGroupsTable.roomId, roomId), inArray(contentTagsTable.contentId, contentIds)))
    .orderBy(tagGroupsTable.order, contentTagsTable.order);
}

export async function getFilterTagNames(roomId: string, tagIds: string[]) {
  if (tagIds.length === 0) return [];

  const rows = await db
    .select({ id: tagsTable.id, name: tagsTable.name })
    .from(tagsTable)
    .innerJoin(tagGroupsTable, eq(tagGroupsTable.id, tagsTable.groupId))
    .where(and(eq(tagGroupsTable.roomId, roomId), inArray(tagsTable.id, tagIds)));
  const names = new Map(rows.map(({ id, name }) => [id, name]));
  return tagIds.map((id) => names.get(id) ?? "不明なタグ");
}

export function getCurrentPageIndex({ page }: SearchParams) {
  if (typeof page !== "string" || !/^\d+$/.test(page)) return 1;
  const index = Number(page);
  return Number.isSafeInteger(index) && index > 0 ? index : 1;
}

export function getSpecifiedTags({ tags }: SearchParams): string[] {
  const values = typeof tags === "string" ? [tags] : (tags ?? []);
  return [...new Set(values.filter((value) => value.length > 0))];
}
