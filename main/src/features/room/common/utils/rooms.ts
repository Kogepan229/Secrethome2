import { optionalInternalApi } from "@/utils/internalApi";
import type { RoomType } from "../types";

export function getRoomHeader(roomId: string) {
  return optionalInternalApi<{ id: string; name: string; roomType: RoomType }>(`/rooms/${encodeURIComponent(roomId)}/header`);
}

export async function getRoomType(roomId: string) {
  return (await getRoomHeader(roomId))?.roomType;
}
