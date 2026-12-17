"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type MouseEvent, type ReactNode, useEffect, useRef } from "react";

const menuId = "room-navigation-menu";

export function RoomMenuButton() {
  const pathname = usePathname();
  if (pathname?.split("/")[2] !== "contents") return null;

  return (
    <button
      type="button"
      aria-label="ルームメニューを開く"
      aria-haspopup="dialog"
      aria-controls={menuId}
      className="-ml-2 grid size-11 shrink-0 place-items-center rounded-lg transition-colors hover:bg-hover-primary md:hidden"
      onClick={(event) => {
        const menu = document.getElementById(menuId);
        if (menu instanceof HTMLDialogElement && !menu.open) {
          event.currentTarget.focus();
          menu.showModal();
        }
      }}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-6">
        <path d="M3 6h18M3 12h18M3 18h18" />
      </svg>
    </button>
  );
}

export function RoomMenu({ roomId, children }: { roomId: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 48rem)");
    function closeOnDesktop() {
      if (desktop.matches && ref.current?.open) ref.current.close();
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  function closeOnSelection(event: MouseEvent<HTMLDialogElement>) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target === event.currentTarget) {
      event.currentTarget.close();
    } else if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && target.closest("a[href]")) {
      event.currentTarget.close();
    }
  }

  return (
    <dialog
      ref={ref}
      id={menuId}
      aria-labelledby={`${menuId}-title`}
      onClick={closeOnSelection}
      className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-[min(20rem,85vw)] max-w-none -translate-x-full overflow-y-auto overscroll-contain border-none bg-white p-0 text-black-primary shadow-xl transition-[translate,display,overlay] transition-discrete duration-200 open:translate-x-0 backdrop:bg-black/50 motion-reduce:transition-none starting:open:-translate-x-full md:hidden"
    >
      <div className="min-h-full">
        <div className="flex min-h-[var(--h-header)] items-center justify-between bg-primary px-4 text-white-primary">
          <h2 id={`${menuId}-title`} className="font-bold tracking-wide">
            ルームメニュー
          </h2>
          <button
            type="button"
            aria-label="ルームメニューを閉じる"
            onClick={() => ref.current?.close()}
            className="-mr-2 grid size-11 place-items-center rounded-lg transition-colors hover:bg-hover-primary"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-6">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <nav aria-label="ルーム内の移動" className="border-b border-border-light-gray py-1.5">
          <Link
            href={`/${roomId}/contents`}
            className="mx-1.5 flex min-h-11 items-center rounded-md px-2.5 transition-colors hover:bg-hover-gray"
          >
            すべてのコンテンツ
          </Link>
          <Link
            href={`/${roomId}/manager`}
            className="mx-1.5 flex min-h-11 items-center rounded-md px-2.5 transition-colors hover:bg-hover-gray"
          >
            管理
          </Link>
        </nav>
        <nav aria-labelledby={`${menuId}-tags`} className="pb-4">
          <h3 id={`${menuId}-tags`} className="px-4 pt-4 pb-1 text-xs font-bold tracking-wider text-disabled-gray">
            タグ一覧
          </h3>
          {children}
        </nav>
      </div>
    </dialog>
  );
}
