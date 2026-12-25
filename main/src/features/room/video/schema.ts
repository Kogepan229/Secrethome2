import { z } from "zod";
import { contentFormSchema } from "../common/schema";

function createVideoFileSchema() {
  return z
    .file({ error: "ファイルを選択してください" })
    .mime(["video/mp4", "video/webm", "video/quicktime"], { error: "対応していない動画ファイルです" });
}

function createImageFileSchema() {
  return z
    .file({ error: "ファイルを選択してください" })
    .mime(["image/png", "image/jpeg", "image/gif", "image/webp"], { error: "対応していない画像ファイルです" });
}

export const uploadVideoContentInfoSchema = contentFormSchema.extend({ roomId: z.string() });

export const uploadVideoContentSchema = uploadVideoContentInfoSchema.extend({
  video: createVideoFileSchema(),
  thumbnail: createImageFileSchema(),
});

export const updateVideoContentInfoSchema = contentFormSchema.extend({ id: z.string() });

export const updateVideoContentSchema = updateVideoContentInfoSchema.extend({
  video: createVideoFileSchema().nullable().optional(),
  thumbnail: createImageFileSchema().nullable().optional(),
});

export type UploadVideoContentInfoSchema = z.infer<typeof uploadVideoContentInfoSchema>;
export type UploadVideoContentSchema = z.infer<typeof uploadVideoContentSchema>;
export type UpdateVideoContentSchema = z.infer<typeof updateVideoContentSchema>;
