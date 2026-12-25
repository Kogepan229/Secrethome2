import { getSideBarTagGroups } from "../utils/contentsApi";
import { RoomMenu } from "./RoomMenu";
import { SideBarTagList } from "./SideBarTagList";

export async function SideBar({ roomId }: { roomId: string }) {
  const groups = await getSideBarTagGroups(roomId);
  const tagLists = groups.map(({ id, name, tags }) => <SideBarTagList key={id} roomId={roomId} groupName={name} tags={tags} />);

  return (
    <>
      {tagLists.length > 0 && (
        <nav aria-label="タグ一覧" className="hidden w-50 shrink-0 md:block">
          <div className="h-10 bg-primary text-center font-bold leading-10 tracking-wide text-white-primary">タグ一覧</div>
          <div className="border-r border-b border-border-light-gray py-1">{tagLists}</div>
        </nav>
      )}
      <RoomMenu roomId={roomId}>
        {tagLists.length > 0 ? tagLists : <p className="px-4 py-3 text-sm text-disabled-gray">タグはありません</p>}
      </RoomMenu>
    </>
  );
}
