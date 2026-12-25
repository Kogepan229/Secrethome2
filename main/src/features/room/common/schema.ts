import { z } from "zod";

export const accessRoomSchema = z.object({ accessKey: z.string() });

export const contentFormSchema = z.object({
  title: z.string().trim().min(1, "1文字以上必要です"),
  description: z
    .string()
    .trim()
    .transform((value) => value || null)
    .nullish(),
});

export type TagGroupSchema = {
  id: string;
  roomId: string;
  name: string;
  description: string | null;
  order: number;
  createdAt: string;
};

export type TagSchema = { id: string; groupId: string; name: string; createdAt: string };
export type TagWithCountSchema = TagSchema & { count: number };
