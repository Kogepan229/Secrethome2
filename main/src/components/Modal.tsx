import type { ComponentPropsWithRef, ReactNode } from "react";

type Props = ComponentPropsWithRef<"dialog"> & {
  children: ReactNode;
};

export function Modal({ ref, children }: Props) {
  return (
    <dialog
      ref={ref}
      className="m-auto w-[min(calc(100vw-2rem),28rem)] rounded-xl border-none text-black-primary shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-[2px]"
    >
      {children}
    </dialog>
  );
}
