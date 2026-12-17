"use client";
import { type FieldMetadata, getInputProps } from "@conform-to/react";
import { ErrorMessage } from "./FormErrorMessage";
import { formControlClass, formStyles } from "./formStyles";

type Props = {
  label: string;
  field: FieldMetadata;
};

export function FormInputText(props: Props) {
  return (
    <div className={formStyles.wrapper()}>
      <label>
        <span className={formStyles.label()}>{props.label}</span>
        <input
          {...getInputProps(props.field, { type: "text" })}
          spellCheck="false"
          autoComplete="off"
          key={props.field.key}
          className={`${formControlClass} h-10`}
        />
      </label>
      <ErrorMessage message={props.field.errors} />
    </div>
  );
}
