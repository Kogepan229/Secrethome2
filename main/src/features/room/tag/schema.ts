import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { tagGroupsTable, tagsTable } from "@/db/schema";

export const createTagGroupSchema = createInsertSchema(tagGroupsTable, {
  name: (schema) => schema.trim().min(1, "1文字以上必要です"),
  description: z
    .string()
    .trim()
    .nullish()
    .transform((value) => value || null),
}).pick({ roomId: true, name: true, description: true });

export const updateTagGroupSchema = createTagGroupSchema.extend({ id: z.string().min(1) });

export const createTagSchema = createInsertSchema(tagsTable, {
  name: (schema) => schema.trim().min(1, "1文字以上必要です"),
}).pick({ groupId: true, name: true });

export const editTagSchema = createInsertSchema(tagsTable).omit({ createdAt: true, groupId: true }).required({ id: true });

export type UpdateTagGroupSchema = z.infer<typeof updateTagGroupSchema>;
export type EditTagSchema = z.infer<typeof editTagSchema>;
