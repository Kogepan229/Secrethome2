import { createInsertSchema } from "drizzle-zod";
import z from "zod/v4";
import { contentsTable } from "@/db/schema";

function createTitleSchema() {
  return (schema: z.ZodString) => schema.trim().min(1, "1文字以上必要です");
}

function createDescriptionSchema() {
  return (schema: z.ZodString) => schema.trim().transform((s) => (s === "" ? null : s));
}

function createImageFileSchema() {
  return z
    .file({ error: "ファイルを選択してください" })
    .mime(["image/png", "image/jpeg", "image/gif", "image/svg+xml", "image/webp"], { error: "画像ファイルではありません" });
}

export const uploadImageContentInfoSchema = createInsertSchema(contentsTable, {
  title: createTitleSchema(),
  description: createDescriptionSchema(),
}).pick({
  roomId: true,
  title: true,
  description: true,
});

export const uploadImageContentSchema = uploadImageContentInfoSchema.extend({
  images: createImageFileSchema().array().min(1, "1枚以上必要です"),
});
