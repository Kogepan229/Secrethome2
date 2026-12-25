import { RoomForm } from "@/features/admin/components/RoomForm";
import type { CreateRoomSchema, UpdateRoomSchema } from "@/features/admin/schema";
import { optionalInternalApi } from "@/utils/internalApi";

export default async function UpdateRoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  const room = await optionalInternalApi<UpdateRoomSchema & Pick<CreateRoomSchema, "roomType">>(
    `/admin/rooms/${encodeURIComponent(roomId)}`,
  );
  if (!room) {
    return <main className="my-16 text-center text-disabled-gray">ルームが見つかりません</main>;
  }

  return (
    <main>
      <RoomForm initialValue={room} backText="戻る" backUrl="/admin" submitText="更新" successMessage="更新しました" />
    </main>
  );
}
