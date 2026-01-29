import { eq } from "drizzle-orm";
import { db } from "@/db/db";
import { roomsTable } from "@/db/schema";
import type { RoomType } from "../types";

export async function getRoomType(roomId: string): Promise<RoomType | undefined> {
  const rooms = await db.select({ roomType: roomsTable.roomType }).from(roomsTable).where(eq(roomsTable.id, roomId));
  return rooms.at(0)?.roomType;
}
