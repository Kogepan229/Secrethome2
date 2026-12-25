import { internalApi, optionalInternalApi } from "@/utils/internalApi";
import type { TagGroupSchema, TagSchema, TagWithCountSchema } from "../../common/schema";

export function getTagGroupsInRoom(roomId: string) {
  return internalApi<TagGroupSchema[]>(`/rooms/${encodeURIComponent(roomId)}/tag-groups`);
}

export function getTagGroup(roomId: string, groupId: string) {
  return optionalInternalApi<Pick<TagGroupSchema, "id" | "roomId" | "name" | "description">>(
    `/rooms/${encodeURIComponent(roomId)}/tag-groups/${encodeURIComponent(groupId)}`,
  );
}

export function getTagsInGroup(groupId: string) {
  return internalApi<TagSchema[]>(`/tag-groups/${encodeURIComponent(groupId)}/tags`);
}

export function getTagsInGroupWithCounts(groupId: string) {
  return internalApi<TagWithCountSchema[]>(`/tag-groups/${encodeURIComponent(groupId)}/tags/counts`);
}
