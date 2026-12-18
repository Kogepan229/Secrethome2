import { twMerge } from "tailwind-merge";
import { tv } from "tailwind-variants/lite";

export const formStyles = tv(
  {
    slots: {
      wrapper: "mt-5",
      label: "mb-1.5 block text-sm font-bold tracking-wide text-primary",
    },
  },
  { twMerge },
)();

export const formControlClass =
  "w-full rounded-md border border-border-gray bg-white px-2.5 text-base text-black-primary outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-border-dark-gray hover:border-border-dark-gray focus:border-border-primary focus:ring-3 focus:ring-border-primary/20 disabled:cursor-not-allowed disabled:bg-hover-gray disabled:text-disabled-gray aria-invalid:border-[#f54c36]";

export const fileInputClass =
  "block w-full cursor-pointer text-sm text-disabled-gray file:mr-3 file:h-9 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-border-primary file:bg-white file:px-3 file:text-sm file:font-medium file:text-black-primary file:shadow-sm file:transition-colors hover:file:bg-hover-gray active:file:bg-active-gray";
