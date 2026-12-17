import { twMerge } from "tailwind-merge";

export const sectionHeaderClass =
  "flex w-full min-h-11 items-center rounded-lg bg-primary px-4 py-2 text-lg font-bold leading-snug tracking-wide text-white-primary shadow-sm";

export const ContentsGridHeader = ({ title, className }: { title: string; className?: string }) => {
  return <h1 className={twMerge(sectionHeaderClass, className)}>{title}</h1>;
};
