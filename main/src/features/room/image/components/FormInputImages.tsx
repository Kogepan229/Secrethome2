"use client";
import type { FieldMetadata } from "@conform-to/react";
import { useControl } from "@conform-to/react/future";
import { createId } from "@paralleldrive/cuid2";
import { type ChangeEvent, useRef, useState } from "react";
import { BasicButton } from "@/components/BasicButton";
import { ErrorMessage } from "@/components/form/FormErrorMessage";
import { formStyles } from "@/components/form/formStyles";

type FormInputImagesProps = {
  imagesField: FieldMetadata;
};

function ImageItem({ file, index }: { file: File; index: number }) {
  return (
    <div className="flex gap-2 bg-white rounded-lg shadow-md border border-gray-200 p-2 hover:shadow-lg transition-shadow duration-100 cursor-pointer">
      <div className="text-sm font-semibold">{index + 1}</div>
      <div className="grow">
        <img src={URL.createObjectURL(file)} alt={file.name} />
      </div>
    </div>
  );
}

export function FormInputImages({ imagesField }: FormInputImagesProps) {
  const [imageFiles, setImageFiles] = useState<{ key: string; file: File }[]>([]);
  const inputImagesRef = useRef<HTMLInputElement>(null);
  const control = useControl();

  const handleOnChangeImages = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files) {
      const fileArray = Array.from(files);

      control.change([...(control.files ?? []), ...fileArray]);
      setImageFiles((current) => [...current, ...fileArray.map((file) => ({ key: createId(), file }))]);
    }

    // 連続で同じファイルを選択できるようにクリア
    inputImagesRef.current!.value = "";
  };

  const imageElements = imageFiles.map((fileObj, index) => {
    const { key, file } = fileObj;
    return <ImageItem file={file} index={index} key={key} />;
  });

  return (
    <div className={formStyles.wrapper()}>
      <div className={formStyles.label()}>画像ファイル</div>
      <BasicButton type="button" onClick={() => inputImagesRef.current?.click()}>
        画像を追加
      </BasicButton>
      <input ref={inputImagesRef} multiple type="file" accept="image/*" onChange={handleOnChangeImages} className="hidden" />
      <div className="flex flex-col gap-2">{imageElements}</div>
      <input type="file" name={imagesField.name} hidden ref={control.register} />
      <ErrorMessage message={imagesField.errors} />
    </div>
  );
}
