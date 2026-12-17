"use client";
import { type FieldMetadata, getInputProps } from "@conform-to/react";
import { ErrorMessage } from "./FormErrorMessage";
import { formControlClass, formStyles } from "./formStyles";

type Props = {
  label: string;
  field: FieldMetadata;
};

export function FormInputTextArea(props: Props) {
  return (
    <div className={formStyles.wrapper()}>
      <label>
        <span className={formStyles.label()}>{props.label}</span>
        <textarea
          {...getInputProps(props.field, { type: "text" })}
          spellCheck="false"
          autoComplete="off"
          key={props.field.key}
          className={`${formControlClass} block h-24 min-h-16 resize-y py-2 leading-relaxed`}
        />
      </label>
      <ErrorMessage message={props.field.errors} />
    </div>
  );
}
