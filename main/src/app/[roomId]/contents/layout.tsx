import Link from "next/link";
import { buttonStyle } from "@/components/BasicButton";
import { SideBar } from "@/features/room/common/components/SideBar";

export default async function RootLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ roomId: string }>;
}>) {
  const { roomId } = await params;
  return (
    <div>
      <div className="hidden h-15 w-50 items-center px-2.5 md:flex">
        <Link href={`/${roomId}/manager`} className={buttonStyle({ color: "primary", class: "w-full rounded-sm text-center" })}>
          管理
        </Link>
      </div>
      <div className="md:flex">
        <SideBar roomId={roomId} />
        <div className="min-w-0 grow basis-0 pt-4 md:pt-0">{children}</div>
      </div>
    </div>
  );
}
