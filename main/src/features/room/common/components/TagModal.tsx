import ky from "ky";
import React, { type Dispatch, type SetStateAction, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import useSWR from "swr";
import CrossIcon from "@/assets/button/cross.svg";
import type { TagGroupSchema, TagSchema } from "../schema";

function filterAvailableTags(all: TagSchema[] | undefined, selected: TagSchema[]): TagSchema[] {
  if (!all) {
    return [];
  }

  return all.filter((tag) => {
    return !selected.some((selectedTag) => {
      return selectedTag.id === tag.id;
    });
  });
}

function TagList({
  groupId,
  selectedTagList,
  selectCallback,
}: {
  groupId: string | undefined;
  selectedTagList: TagSchema[];
  selectCallback: Dispatch<SetStateAction<TagSchema[]>>;
}) {
  const { data } = useSWR(`/api/tag/${groupId}`, (url) => ky.get(url).then((res) => res.json<TagSchema[]>()), {
    revalidateOnFocus: false,
  });

  const tags = filterAvailableTags(data, selectedTagList).map((tag) => {
    return (
      <div
        className="mx-1 h-9 cursor-pointer rounded-md px-2.5 text-sm leading-9 transition-colors hover:bg-hover-gray active:bg-active-gray"
        onClick={() => selectCallback((current) => [...current, tag])}
        key={tag.id}
      >
        {tag.name}
      </div>
    );
  });

  return (
    <div className="min-h-0 grow overflow-y-auto py-1">
      <div>{tags}</div>
    </div>
  );
}

export function TagModal({
  shouldShow,
  tagGroups,
  selectedTagList,
  closeCallback,
  selectCallback,
}: {
  shouldShow: boolean;
  tagGroups: TagGroupSchema[];
  selectedTagList: TagSchema[];
  closeCallback: () => void;
  selectCallback: Dispatch<SetStateAction<TagSchema[]>>;
}) {
  const [selectedGroup, setSelectedGroup] = useState<string | undefined>(() => {
    if (tagGroups.length > 0) {
      return tagGroups[0].id;
    }
    return undefined;
  });

  // State for drag functionality
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const modalRef = useRef<HTMLDivElement>(null);

  // Start dragging
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (modalRef.current) {
      const rect = modalRef.current.getBoundingClientRect();
      setDragOffset({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });
      setIsDragging(true);
    }
  }, []);

  // Common function to constrain position within screen boundaries
  const constrainPositionToScreen = useCallback((x: number, y: number) => {
    if (!modalRef.current) {
      return { x, y };
    }

    const modalRect = modalRef.current.getBoundingClientRect();
    const modalWidth = modalRect.width;
    const modalHeight = modalRect.height;

    const windowWidth = document.documentElement.clientWidth;
    const windowHeight = window.innerHeight;

    // Constrain within screen boundaries
    const constrainedX = Math.max(0, Math.min(x, windowWidth - modalWidth));
    const constrainedY = Math.max(0, Math.min(y, windowHeight - modalHeight));

    return { x: constrainedX, y: constrainedY };
  }, []);

  // During dragging
  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (isDragging) {
        // Calculate new position
        const newX = e.clientX - dragOffset.x;
        const newY = e.clientY - dragOffset.y;

        // Constrain within screen boundaries
        const constrainedPosition = constrainPositionToScreen(newX, newY);

        setPosition(constrainedPosition);
      }
    },
    [isDragging, dragOffset, constrainPositionToScreen],
  );

  // End dragging
  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // End dragging when mouse leaves window
  const handleMouseLeave = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Function to adjust modal position within screen
  const adjustModalPosition = useCallback(() => {
    // Constrain within screen boundaries
    const constrainedPosition = constrainPositionToScreen(position.x, position.y);

    // Update only if position has changed
    if (constrainedPosition.x !== position.x || constrainedPosition.y !== position.y) {
      setPosition(constrainedPosition);
    }
  }, [position.x, position.y, constrainPositionToScreen]);

  // Handle resize event
  const handleResize = useCallback(() => {
    adjustModalPosition();
  }, [adjustModalPosition]);

  // Add/remove mouse event listeners
  useEffect(() => {
    if (isDragging) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.addEventListener("mouseleave", handleMouseLeave);
      return () => {
        document.removeEventListener("mousemove", handleMouseMove);
        document.removeEventListener("mouseup", handleMouseUp);
        document.removeEventListener("mouseleave", handleMouseLeave);
      };
    }
  }, [isDragging, handleMouseMove, handleMouseUp, handleMouseLeave]);

  // Center modal when displayed
  useLayoutEffect(() => {
    if (shouldShow) {
      if (!modalRef.current) return;

      const modalRect = modalRef.current.getBoundingClientRect();
      const modalWidth = modalRect.width;
      const modalHeight = modalRect.height;

      const windowWidth = document.documentElement.clientWidth;
      const windowHeight = window.innerHeight;

      const centerX = (windowWidth - modalWidth) / 2;
      const centerY = (windowHeight - modalHeight) / 2;

      setPosition({ x: centerX, y: centerY });
    }
  }, [shouldShow]);

  // Add/remove resize event listeners
  useEffect(() => {
    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, [handleResize]);

  const groupOptions = tagGroups.map((group) => {
    return (
      <option value={group.id} key={group.id}>
        {group.name}
      </option>
    );
  });

  if (!shouldShow) {
    return null;
  }
  return (
    <div
      ref={modalRef}
      className="fixed z-100 flex h-100 w-75 flex-col overflow-hidden rounded-xl border border-border-primary bg-white shadow-2xl shadow-black/20 select-none"
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        cursor: isDragging ? "grabbing" : "default",
      }}
    >
      <div className="flex h-10 w-full shrink-0 cursor-grab bg-border-primary active:cursor-grabbing" onMouseDown={handleMouseDown}>
        <div className="grow pl-3 font-bold leading-10 tracking-wide text-white-primary">タグ一覧</div>
        <div className="flex size-10 cursor-pointer items-center justify-center transition-colors hover:bg-primary" onClick={closeCallback}>
          <CrossIcon width={12} height={12} style={{ fill: "white" }} />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 border-b border-b-border-light-gray px-3 py-2">
        <div className="shrink-0 text-sm font-bold text-primary">グループ</div>
        <select
          className="h-8 min-w-0 grow cursor-pointer rounded-md border border-border-gray bg-white px-2 text-sm outline-none transition-colors hover:border-border-dark-gray focus:border-border-primary"
          value={selectedGroup}
          onChange={(e) => setSelectedGroup(e.currentTarget.value)}
        >
          {groupOptions}
        </select>
      </div>
      <TagList groupId={selectedGroup} selectedTagList={selectedTagList} selectCallback={selectCallback} />
    </div>
  );
}
