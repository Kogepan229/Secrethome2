"use client";

import { type ReactNode, useId, useState } from "react";

export function SideBarPanel({ children }: { children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <nav aria-label="タグ一覧" className="mx-4 mb-4 md:mx-0 md:mb-0 md:w-50 md:shrink-0">
      <button
        type="button"
        aria-controls={id}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 w-full items-center justify-between rounded-t-sm bg-primary px-3 text-white-primary md:hidden"
      >
        タグ一覧
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      <div className="hidden h-10 bg-primary text-center leading-10 text-white-primary md:block">タグ一覧</div>
      <div id={id} className={`${open ? "" : "hidden"} border border-t-0 border-border-gray md:block md:border-l-0`}>
        {children}
      </div>
    </nav>
  );
}
