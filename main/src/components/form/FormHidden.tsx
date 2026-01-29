"use client";

import { type FieldMetadata, getInputProps } from "@conform-to/react";

export function FormHidden({ field, ref }: { field: FieldMetadata; ref?: React.RefObject<HTMLInputElement> }) {
  return <input {...getInputProps(field, { type: "hidden" })} key={field.key} ref={ref} />;
}
