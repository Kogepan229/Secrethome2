import type { ButtonHTMLAttributes, ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import { tv, type VariantProps } from "tailwind-variants/lite";

export const buttonStyle = tv(
  {
    base: "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium shadow-sm transition-[background-color,border-color,color,box-shadow] duration-150 select-none disabled:cursor-not-allowed disabled:shadow-none",
    variants: {
      color: {
        white:
          "border border-border-primary bg-white text-black-primary hover:bg-hover-gray active:bg-active-gray disabled:border-border-gray disabled:bg-hover-gray disabled:text-disabled-gray/70",
        whiteRed:
          "border border-red-400 bg-white text-black-primary hover:bg-hover-gray active:bg-active-gray disabled:border-border-gray disabled:bg-hover-gray disabled:text-disabled-gray/70",
        primary: "bg-primary text-white-primary hover:bg-hover-primary active:bg-primary",
        lightPrimary: "bg-light-primary text-white-primary hover:bg-hover-primary active:bg-primary",
      },
    },
    defaultVariants: {
      color: "white",
    },
  },
  { twMerge },
);

type ButtonType = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonStyle> & {
    children: ReactNode;
  };

export function BasicButton({ children, className, type = "button", ...props }: ButtonType) {
  return (
    <button {...props} type={type} className={buttonStyle({ class: className, ...props })}>
      {children}
    </button>
  );
}
