import { RoomHeader } from "@/components/RoomHeader";
import { getRoomHeader } from "@/features/room/common/utils/rooms";

export default async function RootLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ roomId: string }>;
}>) {
  const room = await getRoomHeader((await params).roomId);

  if (!room) {
    return <p className="my-16 text-center text-disabled-gray">ルームが見つかりません</p>;
  }
  return (
    <>
      <RoomHeader roomName={room.name} link={`/${room.id}/contents`} />
      {children}
    </>
  );
}
