import { NextResponse } from "next/server";
import { getTagGroupsInRoom } from "@/features/room/tag/utils/tag";

export async function GET(_request: Request, { params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;

  const groups = await getTagGroupsInRoom(roomId);

  return NextResponse.json(groups);
}
