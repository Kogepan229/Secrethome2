import { z } from "zod";

export const updateRoomSchema = z.object({
  id: z.string(),
  name: z.string().trim().min(1, "1文字以上必要です"),
  description: z
    .string()
    .trim()
    .transform((value) => value || null)
    .nullish(),
  accessKey: z.string().trim().min(1, "1文字以上必要です"),
});

export const createRoomSchema = updateRoomSchema.extend({ roomType: z.enum(["video", "image"]) });

export type CreateRoomSchema = z.infer<typeof createRoomSchema>;
export type UpdateRoomSchema = z.infer<typeof updateRoomSchema>;
