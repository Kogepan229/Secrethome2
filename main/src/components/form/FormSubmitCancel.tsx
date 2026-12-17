import Link from "next/link";
import { BasicButton } from "../BasicButton";

export function FormSubmitCalcel({
  cancelText,
  hrefCancel,
  submitText,
  dirty,
  disabled,
}: {
  cancelText: string;
  hrefCancel: string;
  submitText: string;
  dirty: boolean;
  disabled?: boolean;
}) {
  function handleClickCancel(e: React.MouseEvent<HTMLButtonElement, MouseEvent>) {
    if (dirty) {
      const confirmed = confirm("このページから移動しますか？入力内容は破棄されます。");
      if (!confirmed) {
        e.preventDefault();
      }
    }
  }

  return (
    <div className="mt-3 flex w-full items-center justify-between gap-3">
      <Link href={hrefCancel}>
        <BasicButton type="button" onClick={handleClickCancel} color="whiteRed" className="w-fit min-w-20">
          {cancelText}
        </BasicButton>
      </Link>
      <BasicButton type="submit" disabled={disabled} className="w-fit min-w-20">
        {submitText}
      </BasicButton>
    </div>
  );
}
