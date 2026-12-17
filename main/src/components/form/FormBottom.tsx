"use client";
import type { ReactNode } from "react";
import { ErrorMessage } from "./FormErrorMessage";

export function FormBottom({ formErrors, children }: { formErrors?: string | string[]; children: ReactNode }) {
  return (
    <div className="mt-8 border-t border-t-border-light-gray pt-4">
      <ErrorMessage message={formErrors} />
      {children}
    </div>
  );
}
