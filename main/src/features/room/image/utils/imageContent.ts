import { eq } from "drizzle-orm";
import { db } from "@/db/db";
import { contentImagesTable, mediaAssetsTable } from "@/db/schema";
import { getMediaAssetUrl } from "@/utils/urls";

export async function getContentImages(contentId: string) {
  const images = await db
    .select({
      assetId: contentImagesTable.assetId,
      name: mediaAssetsTable.originalName,
      storageKey: mediaAssetsTable.storageKey,
    })
    .from(contentImagesTable)
    .innerJoin(mediaAssetsTable, eq(contentImagesTable.assetId, mediaAssetsTable.id))
    .where(eq(contentImagesTable.contentId, contentId))
    .orderBy(contentImagesTable.index);

  return images.map((image) => ({
    assetId: image.assetId,
    name: image.name,
    previewUrl: getMediaAssetUrl(image.storageKey),
  }));
}
