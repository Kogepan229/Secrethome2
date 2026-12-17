import Link from "next/link";
import { RoomMenuButton } from "@/features/room/common/components/RoomMenu";

export const RoomHeader = ({ roomName, link }: { roomName: string; link: string }) => {
  return (
    <header className="relative z-10 grid h-header w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3 bg-primary px-4 text-white-primary shadow-md shadow-black/10 md:grid-cols-[1fr_minmax(0,2fr)_1fr] md:px-5">
      <div className="flex items-center gap-2">
        <RoomMenuButton />
        <Link
          href="/"
          className="w-fit whitespace-nowrap font-oswald text-xl tracking-wide transition-opacity hover:opacity-80 md:text-2xl"
        >
          Secret Home
        </Link>
      </div>
      <Link
        href={link}
        className="truncate text-right font-oswald text-lg tracking-wide transition-opacity hover:opacity-80 md:text-center md:text-2xl"
      >
        {roomName}
      </Link>
    </header>
  );
};
