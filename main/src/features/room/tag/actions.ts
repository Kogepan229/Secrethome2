"use server";
import type { SubmissionResult } from "@conform-to/react";
import { parseWithZod } from "@conform-to/zod/v4";
import { revalidatePath } from "next/cache";
import { InternalApiError, internalApi } from "@/utils/internalApi";
import { createTagGroupSchema, createTagSchema, editTagSchema, updateTagGroupSchema } from "./schema";

function isDuplicateTagGroupName(error: unknown) {
  return error instanceof InternalApiError && error.code === "tagGroupName";
}

export async function createTagGroupAction(_prev: unknown, formData: FormData): Promise<SubmissionResult<string[]>> {
  const submission = parseWithZod(formData, { schema: createTagGroupSchema });
  if (submission.status !== "success") {
    return submission.reply();
  }

  try {
    const { roomId, ...fields } = submission.value;
    await internalApi<void>(`/rooms/${encodeURIComponent(roomId)}/tag-groups`, { method: "POST", body: fields });
  } catch (e) {
    if (isDuplicateTagGroupName(e)) {
      return submission.reply({ fieldErrors: { name: ["指定されたタググループ名は既に使用されています"] } });
    }
    console.error(e);
    return submission.reply({ formErrors: ["不明なエラーが発生しました"] });
  }
  revalidatePath(`/${encodeURIComponent(submission.value.roomId)}/manager/tags`);
  return submission.reply();
}

export async function updateTagGroupAction(_prev: unknown, formData: FormData): Promise<SubmissionResult<string[]>> {
  const submission = parseWithZod(formData, { schema: updateTagGroupSchema });
  if (submission.status !== "success") {
    return submission.reply();
  }

  const { id, roomId, name, description } = submission.value;
  try {
    await internalApi<void>(`/rooms/${encodeURIComponent(roomId)}/tag-groups/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: { name, description },
    });
  } catch (e) {
    if (e instanceof InternalApiError && e.status === 404) {
      return submission.reply({ formErrors: ["タググループが見つかりません"] });
    }
    if (isDuplicateTagGroupName(e)) {
      return submission.reply({ fieldErrors: { name: ["指定されたタググループ名は既に使用されています"] } });
    }
    console.error(e);
    return submission.reply({ formErrors: ["タググループを更新できませんでした"] });
  }

  revalidatePath(`/${encodeURIComponent(roomId)}/manager/tags`);
  return submission.reply();
}

export async function createTagAction(_prev: unknown, formData: FormData): Promise<SubmissionResult<string[]>> {
  const submission = parseWithZod(formData, { schema: createTagSchema });
  if (submission.status !== "success") {
    return submission.reply();
  }

  try {
    const { groupId, name } = submission.value;
    await internalApi<void>(`/tag-groups/${encodeURIComponent(groupId)}/tags`, { method: "POST", body: { name } });
    return submission.reply();
  } catch (e) {
    if (e instanceof InternalApiError) {
      if (e.code === "tagName") {
        return submission.reply({ fieldErrors: { name: ["指定されたタグ名は既に使用されています"] } });
      }
    }
    console.error(e);
    return submission.reply({ formErrors: ["不明なエラーが発生しました"] });
  }
}

export async function editTagAction(_prev: unknown, formData: FormData): Promise<SubmissionResult<string[]>> {
  const submission = parseWithZod(formData, { schema: editTagSchema });
  if (submission.status !== "success") {
    return submission.reply();
  }

  try {
    const { id, name } = submission.value;
    await internalApi<void>(`/tags/${encodeURIComponent(id)}`, { method: "PUT", body: { name } });
    return submission.reply();
  } catch (e) {
    if (e instanceof InternalApiError) {
      if (e.status === 404) return submission.reply();
      if (e.code === "tagName") {
        return submission.reply({ fieldErrors: { name: ["指定されたタグ名は既に使用されています"] } });
      }
    }
    console.error(e);
    return submission.reply({ formErrors: ["不明なエラーが発生しました"] });
  }
}
