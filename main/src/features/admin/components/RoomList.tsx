"use server";
import Link from "next/link";
import { connection } from "next/server";
import { internalApi } from "@/utils/internalApi";

export async function RoomList() {
  await connection();
  const rooms = await internalApi<{ id: string; name: string; roomType: string; accessKey: string }[]>("/admin/rooms");
  const roomList = rooms.map((room) => {
    return (
      <li key={room.id} className="[&+&]:border-t [&+&]:border-border-light-gray">
        <Link href={`/admin/${room.id}/update`} className="block px-5 py-4 transition-colors hover:bg-hover-gray active:bg-active-gray">
          <span className="font-bold text-black-primary">{room.name}</span>
          <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-0.5 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="font-bold text-disabled-gray">タイプ</dt>
            <dd>{room.roomType}</dd>
            <dt className="font-bold text-disabled-gray">Access Key</dt>
            <dd className="break-all">{room.accessKey}</dd>
          </dl>
        </Link>
      </li>
    );
  });

  return <ul className="mb-12 overflow-hidden rounded-lg border border-border-light-gray bg-white shadow-sm">{roomList}</ul>;
}
