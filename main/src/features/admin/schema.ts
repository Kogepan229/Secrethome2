import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import type { z } from "zod";
import { roomsTable } from "@/db/schema";

export const createRoomSchema = createInsertSchema(roomsTable, {
  name: (schema) => schema.trim().min(1, "1文字以上必要です"),
  description: (schema) => schema.trim().transform((s) => (s === "" ? null : s)),
  accessKey: (schema) => schema.trim().min(1, "1文字以上必要です"),
}).pick({
  id: true,
  name: true,
  description: true,
  roomType: true,
  accessKey: true,
});

export const updateRoomSchema = createSelectSchema(roomsTable, {
  name: (schema) => schema.trim().min(1, "1文字以上必要です"),
  description: (schema) =>
    schema
      .trim()
      .transform((s) => (s === "" ? null : s))
      .optional(),
  accessKey: (schema) => schema.trim().min(1, "1文字以上必要です"),
}).pick({
  id: true,
  name: true,
  description: true,
  accessKey: true,
});

export type CreateRoomSchema = z.infer<typeof createRoomSchema>;

export type UpdateRoomSchema = z.infer<typeof updateRoomSchema>;
