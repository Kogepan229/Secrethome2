"use client";
import Link from "next/link";
import { type MouseEventHandler, useEffect, useRef } from "react";
import { BasicButton } from "./BasicButton";

function CloseButton({ closeText, onClose }: { closeText: string; onClose: string | MouseEventHandler<HTMLButtonElement> }) {
  if (typeof onClose === "string") {
    return (
      <div className="w-fit m-auto">
        <Link href={onClose}>
          <BasicButton className="m-auto min-w-24">{closeText}</BasicButton>
        </Link>
      </div>
    );
  }
  return (
    <div className="w-fit m-auto">
      <BasicButton onClick={onClose} className="m-auto min-w-24">
        {closeText}
      </BasicButton>
    </div>
  );
}

export function MessageModal({
  open,
  message,
  closeText,
  onClose,
}: {
  open: boolean;
  message: string;
  closeText: string;
  onClose: string | MouseEventHandler<HTMLButtonElement>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!dialogRef.current) {
      return;
    }
    if (open) {
      dialogRef.current.showModal();
    } else {
      dialogRef.current.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="m-auto w-[min(calc(100vw-2rem),32rem)] rounded-xl border-none px-6 pt-12 pb-8 shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex min-h-28 items-center justify-center pb-6">
        <p className="text-center text-xl font-bold text-black-primary">{message}</p>
      </div>
      <CloseButton closeText={closeText} onClose={onClose} />
    </dialog>
  );
}
