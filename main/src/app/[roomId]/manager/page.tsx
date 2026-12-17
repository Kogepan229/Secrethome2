import Link from "next/link";
import { ContentsGridHeader } from "@/components/ContentsGridHeader";
import { UploadSessionList } from "@/features/room/common/components/UploadSessionList";

const LinkItem = ({ url, text }: { url: string; text: string }) => {
  return (
    <li className="[&+&]:border-t [&+&]:border-t-border-light-gray">
      <Link
        href={url}
        className="group flex min-h-12 items-center justify-between px-5 transition-colors hover:bg-hover-gray active:bg-active-gray"
      >
        <span>{text}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-4 text-border-dark-gray transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
        >
          <path d="m6 4 4 4-4 4" />
        </svg>
      </Link>
    </li>
  );
};

export default async function ManagerPage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;

  return (
    <main className="max-w-125 m-auto my-12 px-5">
      <ContentsGridHeader title={"管理"} />
      <ul className="mt-3 overflow-hidden rounded-lg border border-border-light-gray bg-white shadow-sm">
        <LinkItem url={`/${roomId}/manager/upload`} text={"コンテンツ追加"} />
        <LinkItem url={`/${roomId}/manager/tags`} text={"タグ管理"} />
      </ul>
      <UploadSessionList roomId={roomId} />
    </main>
  );
}
