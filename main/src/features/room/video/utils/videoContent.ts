import { eq } from "drizzle-orm";
import { db } from "@/db/db";
import { contentVideoTable, mediaAssetsTable } from "@/db/schema";

export async function getVideoInfo(contentId: string) {
  return (
    await db
      .select({
        assetId: contentVideoTable.assetId,
        playbackMode: contentVideoTable.playbackMode,
        storageKey: mediaAssetsTable.storageKey,
        originalName: mediaAssetsTable.originalName,
      })
      .from(contentVideoTable)
      .innerJoin(mediaAssetsTable, eq(contentVideoTable.assetId, mediaAssetsTable.id))
      .where(eq(contentVideoTable.contentId, contentId))
  ).at(0);
}
