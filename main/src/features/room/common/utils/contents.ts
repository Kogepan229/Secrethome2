import type { SearchParams } from "@/utils/searchParams";

export function getCurrentPageIndex({ page }: SearchParams) {
  if (typeof page !== "string" || !/^\d+$/.test(page)) return 1;
  const index = Number(page);
  return Number.isSafeInteger(index) && index > 0 ? index : 1;
}

export function getSpecifiedTags({ tags }: SearchParams): string[] {
  const values = typeof tags === "string" ? [tags] : (tags ?? []);
  return [...new Set(values.filter((value) => value.length > 0))];
}
