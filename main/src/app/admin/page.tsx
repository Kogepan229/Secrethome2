import Link from "next/link";
import { buttonStyle } from "@/components/BasicButton";
import { ContentsGridHeader } from "@/components/ContentsGridHeader";
import { RoomList } from "@/features/admin/components/RoomList";

export default function AdminPage() {
  return (
    <main className="m-auto mt-12 w-[60%] max-sm:w-[90%]">
      <ContentsGridHeader title="ルームリスト" />
      <Link href="/admin/create" className={buttonStyle({ class: "my-3" })}>
        新規作成
      </Link>
      <RoomList />
    </main>
  );
}
