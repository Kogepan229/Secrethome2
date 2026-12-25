import { Suspense } from "react";
import { getSideBarTagGroups } from "../utils/contentsApi";
import { SideBarTagList } from "./SideBarTagList";

export async function SideBar({ roomId }: { roomId: string }) {
  const groups = await getSideBarTagGroups(roomId);
  return (
    <Suspense>
      <SideBarTagList roomId={roomId} groups={groups} />
    </Suspense>
  );
}
