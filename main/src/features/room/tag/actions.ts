"use server";
import type { SubmissionResult } from "@conform-to/react";
import { parseWithZod } from "@conform-to/zod/v4";
import { and, DrizzleQueryError, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { DatabaseError } from "pg";
import { db } from "@/db/db";
import { tagGroupsTable, tagsTable } from "@/db/schema";
import { createTagGroupSchema, createTagSchema, editTagSchema, updateTagGroupSchema } from "./schema";

function isDuplicateTagGroupName(error: unknown) {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return cause instanceof DatabaseError && cause.constraint === "tag_groups_room_id_name_unique";
}

export async function createTagGroupAction(_prev: unknown, formData: FormData): Promise<SubmissionResult<string[]>> {
  const submission = parseWithZod(formData, { schema: createTagGroupSchema });
  if (submission.status !== "success") {
    return submission.reply();
  }

  try {
    await db.insert(tagGroupsTable).values(submission.value);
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
    const [updated] = await db
      .update(tagGroupsTable)
      .set({ name, description })
      .where(and(eq(tagGroupsTable.id, id), eq(tagGroupsTable.roomId, roomId)))
      .returning({ id: tagGroupsTable.id });
    if (!updated) {
      return submission.reply({ formErrors: ["タググループが見つかりません"] });
    }
  } catch (e) {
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
    await db.insert(tagsTable).values(submission.value);
    // return submission.reply({ resetForm: true });
    return submission.reply();
  } catch (e) {
    if (e instanceof DatabaseError) {
      if (e.constraint === "tags_group_id_name_unique") {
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
    await db.update(tagsTable).set(submission.value).where(eq(tagsTable.id, submission.value.id));
    return submission.reply();
  } catch (e) {
    if (e instanceof DatabaseError) {
      if (e.constraint === "tags_group_id_name_unique") {
        return submission.reply({ fieldErrors: { name: ["指定されたタグ名は既に使用されています"] } });
      }
    }
    console.error(e);
    return submission.reply({ formErrors: ["不明なエラーが発生しました"] });
  }
}
