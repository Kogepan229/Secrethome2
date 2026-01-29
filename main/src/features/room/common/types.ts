import type { roomTypeEnum } from "@/db/schema";

export type RoomType = (typeof roomTypeEnum.enumValues)[number];
