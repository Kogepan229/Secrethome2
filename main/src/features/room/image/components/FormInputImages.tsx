"use client";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  type DragEndEvent,
  type DragStartEvent,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { FieldMetadata } from "@conform-to/react";
import { useControl } from "@conform-to/react/future";
import { createId } from "@paralleldrive/cuid2";
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { BasicButton } from "@/components/BasicButton";
import { ErrorMessage } from "@/components/form/FormErrorMessage";
import { formStyles } from "@/components/form/formStyles";

const IMAGE_UPLOAD_FIELD_HELP =
  "カードをグリッド表示しています。画像をクリックすると拡大表示できます。プレビュー中は「前へ／次へ」または矢印キー（←→）で隣の画像に切り替えられます。「⋮⋮」をドラッグして任意の位置へ移動するか、↑↓で順序を入れ替えられます。左から上段→下段の順でアップロードされます。";

type FormInputImagesProps = {
  imagesField: FieldMetadata;
  initialImages?: ExistingImageInput[];
  onEntriesChange?: (entries: ImageInputEntry[]) => void;
};

export type ExistingImageInput = {
  assetId: string;
  name: string;
  previewUrl: string;
};

export type ImageInputEntry = {
  key: string;
  previewUrl: string;
  name: string;
} & ({ kind: "existing"; assetId: string } | { kind: "upload"; file: File });

function SortableImageCard({
  entry,
  index,
  total,
  onMoveUp,
  onMoveDown,
  onRemove,
  onReplace,
  onOpenPreview,
}: {
  entry: ImageInputEntry;
  index: number;
  total: number;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
  onReplace: () => void;
  onOpenPreview: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: entry.key,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`outline-none flex flex-col h-full min-h-0 select-none bg-white rounded-xl border border-gray-200 shadow-md overflow-hidden ${isDragging ? "z-10 opacity-50 shadow-lg" : ""
        }`}
    >
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-gray-100 bg-gray-50/80 shrink-0">
        <span className="text-xs font-bold tabular-nums text-primary w-6 text-center">{index + 1}</span>
        <button
          ref={setActivatorNodeRef}
          type="button"
          className="cursor-grab touch-none select-none rounded px-1.5 py-1 text-gray-500 [-webkit-tap-highlight-color:transparent] outline-none ring-0 hover:bg-white hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 active:cursor-grabbing"
          aria-label={`${index + 1}番目をドラッグして並び替え`}
          {...attributes}
          {...listeners}
          onMouseDown={(e) => e.preventDefault()}
        >
          ⋮⋮
        </button>
        <div className="flex-1 min-w-0" />
        <BasicButton type="button" className="!h-7 !px-2 !text-xs shrink-0" onClick={onReplace} aria-label="この画像を置換する">
          置換
        </BasicButton>
        <BasicButton type="button" color="whiteRed" className="!h-7 !px-2 !text-xs shrink-0" onClick={onRemove} aria-label="この画像をリストから外す">
          削除
        </BasicButton>
      </div>
      <button
        type="button"
        onClick={onOpenPreview}
        className="relative w-full aspect-[4/3] bg-gray-100 shrink-0 block border-0 p-0 cursor-zoom-in text-left outline-offset-2 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
        aria-label={`${index + 1}番目の画像を拡大表示`}
      >
        <img
          src={entry.previewUrl}
          alt=""
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          loading="lazy"
        />
      </button>
      <div className="px-2 py-1.5 text-xs text-gray-700 truncate shrink-0 border-t border-gray-100" title={entry.name}>
        {entry.name}
      </div>
      <div className="flex gap-1.5 justify-center px-2 pb-2 shrink-0">
        <BasicButton type="button" className="!h-8 flex-1 !text-sm" onClick={onMoveUp} disabled={index === 0} aria-label="ひとつ前へ">
          ↑
        </BasicButton>
        <BasicButton type="button" className="!h-8 flex-1 !text-sm" onClick={onMoveDown} disabled={index >= total - 1} aria-label="ひとつ後へ">
          ↓
        </BasicButton>
      </div>
    </li>
  );
}

function DragPreviewCard({ entry, index }: { entry: ImageInputEntry; index: number }) {
  return (
    <div className="flex w-[min(100%,11rem)] cursor-grabbing flex-col overflow-hidden rounded-xl border border-gray-200 bg-white opacity-[0.97] shadow-2xl [-webkit-tap-highlight-color:transparent] outline-none ring-0 sm:w-52">
      <div className="flex items-center gap-1 px-2 py-1 border-b border-gray-100 bg-gray-50">
        <span className="text-xs font-bold tabular-nums text-primary w-6 text-center">{index + 1}</span>
        <span className="text-gray-500 px-1">⋮⋮</span>
      </div>
      <div className="relative w-full aspect-[4/3] bg-gray-100">
        <img src={entry.previewUrl} alt="" draggable={false} className="absolute inset-0 h-full w-full object-contain" />
      </div>
      <div className="px-2 py-1 text-xs truncate" title={entry.name}>
        {entry.name}
      </div>
    </div>
  );
}

export function FormInputImages({ imagesField, initialImages = [], onEntriesChange }: FormInputImagesProps) {
  const [imageFiles, setImageFiles] = useState<ImageInputEntry[]>(() =>
    initialImages.map((image) => ({ key: createId(), kind: "existing", ...image })),
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const previewDialogRef = useRef<HTMLDialogElement>(null);
  const inputImagesRef = useRef<HTMLInputElement>(null);
  const inputReplaceRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<string | null>(null);
  const control = useControl();
  const filesRef = useRef(imageFiles);
  filesRef.current = imageFiles;

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  useEffect(() => {
    control.change(imageFiles.filter((entry) => entry.kind === "upload").map((entry) => entry.file));
    onEntriesChange?.(imageFiles);
  }, [imageFiles, control, onEntriesChange]);

  const setEntries = useCallback((updater: ImageInputEntry[] | ((prev: ImageInputEntry[]) => ImageInputEntry[])) => {
    setImageFiles((prev) => (typeof updater === "function" ? updater(prev) : updater));
  }, []);

  useEffect(() => {
    return () => {
      for (const e of filesRef.current) {
        if (e.kind === "upload") URL.revokeObjectURL(e.previewUrl);
      }
    };
  }, []);

  const previewEntry = previewKey ? imageFiles.find((e) => e.key === previewKey) : undefined;
  const previewIndex = previewEntry ? imageFiles.findIndex((e) => e.key === previewKey) : -1;
  const previewTotal = imageFiles.length;
  const canPreviewPrev = previewIndex > 0;
  const canPreviewNext = previewIndex >= 0 && previewIndex < previewTotal - 1;

  const goPreviewPrev = useCallback(() => {
    setPreviewKey((prevKey) => {
      if (!prevKey) return null;
      const files = filesRef.current;
      const idx = files.findIndex((e) => e.key === prevKey);
      if (idx <= 0) return prevKey;
      return files[idx - 1].key;
    });
  }, []);

  const goPreviewNext = useCallback(() => {
    setPreviewKey((prevKey) => {
      if (!prevKey) return null;
      const files = filesRef.current;
      const idx = files.findIndex((e) => e.key === prevKey);
      if (idx < 0 || idx >= files.length - 1) return prevKey;
      return files[idx + 1].key;
    });
  }, []);

  useEffect(() => {
    if (previewKey && !previewEntry) {
      setPreviewKey(null);
    }
  }, [previewKey, previewEntry]);

  useEffect(() => {
    const d = previewDialogRef.current;
    if (!d) return;
    if (previewEntry) {
      if (!d.open) d.showModal();
    } else if (d.open) {
      d.close();
    }
  }, [previewEntry]);

  useEffect(() => {
    if (!previewEntry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPreviewPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goPreviewNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewEntry, goPreviewPrev, goPreviewNext]);

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
    queueMicrotask(() => {
      const el = document.activeElement;
      if (el instanceof HTMLElement) el.blur();
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setEntries((items) => {
      const oldIndex = items.findIndex((i) => i.key === active.id);
      const newIndex = items.findIndex((i) => i.key === over.id);
      if (oldIndex === -1 || newIndex === -1) return items;
      return arrayMove(items, oldIndex, newIndex);
    });
  };

  const handleDragCancel = () => {
    setActiveId(null);
  };

  const handleOnChangeImages = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files?.length) {
      inputImagesRef.current!.value = "";
      return;
    }
    const fileArray = Array.from(files);
    const newEntries: ImageInputEntry[] = fileArray.map((file) => ({
      key: createId(),
      kind: "upload",
      file,
      name: file.name,
      previewUrl: URL.createObjectURL(file),
    }));
    setEntries((current) => [...current, ...newEntries]);
    inputImagesRef.current!.value = "";
  };

  const replaceEntry = (key: string) => {
    replaceTargetRef.current = key;
    inputReplaceRef.current?.click();
  };

  const handleReplaceImage = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const key = replaceTargetRef.current;
    e.target.value = "";
    replaceTargetRef.current = null;
    if (!file || !key) return;
    setEntries((current) =>
      current.map((entry) => {
        if (entry.key !== key) return entry;
        if (entry.kind === "upload") URL.revokeObjectURL(entry.previewUrl);
        return { key, kind: "upload", file, name: file.name, previewUrl: URL.createObjectURL(file) };
      }),
    );
  };

  const removeAt = (key: string) => {
    setEntries((current) => {
      const entry = current.find((x) => x.key === key);
      if (entry?.kind === "upload") URL.revokeObjectURL(entry.previewUrl);
      return current.filter((x) => x.key !== key);
    });
  };

  const moveIndex = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0) return;
    setEntries((current) => {
      if (from >= current.length || to >= current.length) return current;
      return arrayMove(current, from, to);
    });
  };

  const sortableIds = imageFiles.map((e) => e.key);
  const activeEntry = activeId ? imageFiles.find((e) => e.key === activeId) : undefined;
  const activeIndex = activeEntry ? imageFiles.findIndex((e) => e.key === activeId) : -1;

  return (
    <div className={formStyles.wrapper()}>
      <div className={formStyles.label()}>画像ファイル</div>
      <p className="text-sm text-gray-600 mb-2 min-h-[4.5rem]">
        {IMAGE_UPLOAD_FIELD_HELP}
      </p>
      <BasicButton type="button" onClick={() => inputImagesRef.current?.click()}>
        画像を追加
      </BasicButton>
      <input
        ref={inputImagesRef}
        multiple
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={handleOnChangeImages}
        className="hidden"
      />
      <input ref={inputReplaceRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={handleReplaceImage} className="hidden" />
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <SortableContext items={sortableIds} strategy={rectSortingStrategy}>
          <ul
            className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 max-h-[min(78vh,52rem)] overflow-y-auto overflow-x-hidden pr-1 pb-1 [scrollbar-gutter:stable]"
            aria-label="選択した画像の一覧（左から順に、行の上から下へアップロードされます）"
          >
            {imageFiles.map((entry, index) => (
              <SortableImageCard
                key={entry.key}
                entry={entry}
                index={index}
                total={imageFiles.length}
                onMoveUp={() => moveIndex(index, index - 1)}
                onMoveDown={() => moveIndex(index, index + 1)}
                onRemove={() => removeAt(entry.key)}
                onReplace={() => replaceEntry(entry.key)}
                onOpenPreview={() => setPreviewKey(entry.key)}
              />
            ))}
          </ul>
        </SortableContext>
        <DragOverlay
          className="pointer-events-none outline-none [-webkit-tap-highlight-color:transparent]"
          style={{ outline: "none" }}
          dropAnimation={{ duration: 200, easing: "cubic-bezier(0.25, 1, 0.5, 1)" }}
        >
          {activeEntry && activeIndex >= 0 ? <DragPreviewCard entry={activeEntry} index={activeIndex} /> : null}
        </DragOverlay>
      </DndContext>
      <dialog
        ref={previewDialogRef}
        aria-label="画像プレビュー"
        className="box-border m-0 max-h-none max-w-none border-0 bg-transparent p-4 backdrop:bg-black/75 open:fixed open:inset-0 open:z-[200] open:flex open:h-[100dvh] open:w-full open:flex-col open:items-center open:justify-center open:overflow-y-auto"
        onClick={() => previewDialogRef.current?.close()}
        onClose={() => setPreviewKey(null)}
      >
        {previewEntry ? (
          <div
            className="box-border flex max-h-[min(calc(100dvh-2rem),92dvh)] w-[min(calc(100vw-2rem),56rem)] max-w-full flex-col gap-3 overflow-y-auto rounded-xl bg-gray-950 p-4 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="break-all text-sm text-gray-200">{previewEntry.name}</p>
                {previewTotal > 1 ? (
                  <p className="mt-1 text-xs tabular-nums text-gray-400">
                    {previewIndex + 1} / {previewTotal}
                  </p>
                ) : null}
              </div>
              <BasicButton
                type="button"
                className="!h-9 shrink-0"
                onClick={() => previewDialogRef.current?.close()}
              >
                閉じる
              </BasicButton>
            </div>
            <div className="flex h-[min(68vh,60dvh)] min-h-[11rem] w-full shrink-0 items-stretch gap-2 sm:gap-3">
              <BasicButton
                type="button"
                className="!h-auto min-h-[3rem] w-10 shrink-0 self-center !px-0 !text-xl sm:w-12"
                disabled={!canPreviewPrev}
                onClick={goPreviewPrev}
                aria-label="前の画像へ"
              >
                ‹
              </BasicButton>
              <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-auto rounded-lg bg-black/40 p-2">
                <img
                  src={previewEntry.previewUrl}
                  alt={previewEntry.name}
                  draggable={false}
                  className="max-h-full w-auto max-w-full object-contain"
                />
              </div>
              <BasicButton
                type="button"
                className="!h-auto min-h-[3rem] w-10 shrink-0 self-center !px-0 !text-xl sm:w-12"
                disabled={!canPreviewNext}
                onClick={goPreviewNext}
                aria-label="次の画像へ"
              >
                ›
              </BasicButton>
            </div>
          </div>
        ) : null}
      </dialog>
      <input type="file" name={imagesField.name} hidden ref={control.register} />
      <ErrorMessage message={imagesField.errors} />
    </div>
  );
}
