import { z } from "zod";

export const createTagGroupSchema = z.object({
  roomId: z.string(),
  name: z.string().trim().min(1, "1文字以上必要です"),
  description: z
    .string()
    .trim()
    .nullish()
    .transform((value) => value || null),
});

export const updateTagGroupSchema = createTagGroupSchema.extend({ id: z.string().min(1) });

export const createTagSchema = z.object({
  groupId: z.string(),
  name: z.string().trim().min(1, "1文字以上必要です"),
});

export const editTagSchema = z.object({ id: z.string(), name: z.string() });

export type UpdateTagGroupSchema = z.infer<typeof updateTagGroupSchema>;
export type EditTagSchema = z.infer<typeof editTagSchema>;
