"use client";
import type { DetailedHTMLProps, FormHTMLAttributes } from "react";
import { twMerge } from "tailwind-merge";

export function Form(props: DetailedHTMLProps<FormHTMLAttributes<HTMLFormElement>, HTMLFormElement>) {
  const { className, ...rest } = props;
  return <form {...rest} className={twMerge("max-w-125 m-auto mb-10", className)} />;
}
