"use client";
import { useCallback, useRef, useState } from "react";
import EditIcon from "@/assets/button/edit.svg";
import TrashIcon from "@/assets/button/trash.svg";
import { BasicButton } from "@/components/BasicButton";
import { Modal } from "@/components/Modal";
import { deleteTag } from "@/features/room/common/actions";
import type { TagWithCountSchema } from "@/features/room/common/schema";
import { TagEditForm } from "@/features/room/tag/components/TagEditForm";

export function TagManagerTagItem({ tag }: { tag: TagWithCountSchema }) {
  const modalRef = useRef<HTMLDialogElement>(null);
  const [deleted, setDeleted] = useState(false);

  function openEditModal() {
    if (!modalRef.current) {
      return;
    }
    modalRef.current.showModal();
  }

  const closeEditModal = useCallback(() => {
    if (!modalRef.current) {
      return;
    }
    modalRef.current.close();
  }, []);

  async function handleDelete() {
    setDeleted(true);
    const result = await deleteTag(tag.id);
    setDeleted(result);
  }

  if (deleted) return null;

  const deleteButton =
    tag.count === 0 ? (
      <BasicButton
        color="whiteRed"
        aria-label={`${tag.name}を削除`}
        className="invisible size-7 shrink-0 rounded-md p-1 group-hover:visible group-focus-within:visible"
        onClick={handleDelete}
      >
        <TrashIcon width={16} height={16} />
      </BasicButton>
    ) : (
      <BasicButton
        onClick={openEditModal}
        aria-label={`${tag.name}を編集`}
        className="invisible size-7 shrink-0 rounded-md p-1 group-hover:visible group-focus-within:visible"
      >
        <EditIcon width={16} height={16} />
      </BasicButton>
    );

  return (
    <>
      <div className="group mx-1 flex min-h-10 items-center gap-2 rounded-md px-3 transition-colors hover:bg-hover-gray">
        <div className="min-w-0 grow wrap-break-word">{tag.name}</div>
        {deleteButton}
        <div className="w-7.5 shrink-0 rounded-sm border border-border-primary text-center text-sm leading-4 text-primary">{tag.count}</div>
      </div>
      <Modal ref={modalRef}>
        <div className="p-7">
          <h1 className="text-xl font-bold text-black-primary">タグ編集</h1>
          <TagEditForm initialTag={tag} onClose={closeEditModal} />
        </div>
      </Modal>
    </>
  );
}
