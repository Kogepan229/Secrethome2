import { NextResponse } from "next/server";
import { getTagsInGroup } from "@/features/room/tag/utils/tag";

export async function GET(_request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  const groups = await getTagsInGroup(groupId);

  return NextResponse.json(groups);
}
