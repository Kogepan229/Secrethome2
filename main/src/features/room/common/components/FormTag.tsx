import { type Dispatch, type SetStateAction, use, useState } from "react";
import { BasicButton } from "@/components/BasicButton";
import { formStyles } from "@/components/form/formStyles";
import type { TagGroupSchema, TagSchema } from "../schema";
import { TagModal } from "./TagModal";

type Props = {
  label: string;
  tagGroups: Promise<TagGroupSchema[]>;
  selectedTags: TagSchema[];
  setSelectedTags: Dispatch<SetStateAction<TagSchema[]>>;
};

export function FormTag(props: Props) {
  const [isOpenedTagModal, setIsOpenedTagModal] = useState(false);
  const tagGroups = use(props.tagGroups);

  const selectedTagListElements = tagGroups.map((tagGroup) => {
    const tags = props.selectedTags.filter((tag) => tag.groupId === tagGroup.id);
    if (tags.length === 0) return null;

    const tagElements = tags.map((tag) => {
      function removeTag() {
        props.setSelectedTags((current) => current.filter((selectedTag) => selectedTag.id !== tag.id));
      }

      return (
        <span
          className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-border-primary py-0.5 pr-2 pl-2.5 text-sm text-white-primary transition-colors hover:bg-primary"
          onClick={removeTag}
          key={tag.id}
          title="クリックで外す"
        >
          {tag.name}
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="size-3 opacity-80"
          >
            <path d="m4.5 4.5 7 7m0-7-7 7" />
          </svg>
        </span>
      );
    });

    return (
      <div key={tagGroup.id}>
        <span className="mb-1.5 block text-xs font-bold text-disabled-gray">{tagGroup.name}</span>
        <div className="flex flex-wrap gap-1.5">{tagElements}</div>
      </div>
    );
  });

  return (
    <div className={formStyles.wrapper()}>
      <div>
        <div className={formStyles.label()}>{props.label}</div>
        <BasicButton onClick={() => setIsOpenedTagModal((current) => !current)}>{isOpenedTagModal ? "閉じる" : "タグを選択"}</BasicButton>
        <div className="mt-2 flex flex-col gap-3 rounded-lg bg-gray-100 px-3 py-3">
          {props.selectedTags.length > 0 ? selectedTagListElements : <p className="text-sm text-disabled-gray">タグが選択されていません</p>}
        </div>
      </div>
      <TagModal
        shouldShow={isOpenedTagModal}
        tagGroups={tagGroups}
        selectedTagList={props.selectedTags}
        closeCallback={() => setIsOpenedTagModal(false)}
        selectCallback={props.setSelectedTags}
      />
    </div>
  );
}
