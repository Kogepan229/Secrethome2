import z from "zod/v4";
import { contentFormSchema } from "../common/schema";

function createImageFileSchema() {
  return z
    .file({ error: "ファイルを選択してください" })
    .mime(["image/png", "image/jpeg", "image/gif", "image/webp"], { error: "対応していない画像ファイルです" });
}

export const uploadImageContentInfoSchema = contentFormSchema.extend({ roomId: z.string() });

export const uploadImageContentSchema = uploadImageContentInfoSchema.extend({
  // A single named file input is represented as File in Conform's raw payload.
  images: z.preprocess((value) => (value instanceof File ? [value] : value), createImageFileSchema().array().min(1, "1枚以上必要です")),
});

export const updateImageContentInfoSchema = contentFormSchema.extend({ id: z.string() });

export const updateImageContentSchema = updateImageContentInfoSchema.extend({
  images: createImageFileSchema().array().optional(),
});

export type UpdateImageContentSchema = z.infer<typeof updateImageContentSchema>;
