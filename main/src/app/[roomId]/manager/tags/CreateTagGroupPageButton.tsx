import Link from "next/link";
import { buttonStyle } from "@/components/BasicButton";

export function CreateTagGroupPageButton({ roomId }: { roomId: string }) {
  return (
    <Link href={`/${roomId}/manager/tags/create`} className={buttonStyle()}>
      タググループ作成
    </Link>
  );
}
