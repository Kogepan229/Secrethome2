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
    .mime(["image/png", "image/jpeg", "image/gif", "image/webp"], { error: "対応していない画像ファイルです" });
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
  // A single named file input is represented as File in Conform's raw payload.
  images: z.preprocess((value) => (value instanceof File ? [value] : value), createImageFileSchema().array().min(1, "1枚以上必要です")),
});

export const updateImageContentInfoSchema = createInsertSchema(contentsTable, {
  id: (schema) => schema.nonoptional(),
  title: createTitleSchema(),
  description: createDescriptionSchema(),
}).pick({
  id: true,
  title: true,
  description: true,
});

export const updateImageContentSchema = updateImageContentInfoSchema.extend({
  images: createImageFileSchema().array().optional(),
});

export type UpdateImageContentSchema = z.infer<typeof updateImageContentSchema>;
