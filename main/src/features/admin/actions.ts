"use server";
import { parseWithZod } from "@conform-to/zod/v4";
import { InternalApiError, internalApi } from "@/utils/internalApi";
import { createRoomSchema, updateRoomSchema } from "./schema";

export async function createRoomAction(_prev: unknown, formData: FormData) {
  const submission = parseWithZod(formData, { schema: createRoomSchema });
  if (submission.status !== "success") {
    return submission.reply();
  }

  try {
    await internalApi<void>("/admin/rooms", { method: "POST", body: submission.value });
    return submission.reply();
  } catch (e) {
    if (e instanceof InternalApiError) {
      if (e.code === "roomId") {
        return submission.reply({ fieldErrors: { id: ["指定されたIDは既に使用されています"] } });
      }
      if (e.code === "accessKey") {
        return submission.reply({ fieldErrors: { accessKey: ["指定されたキーは既に使用されています"] } });
      }
    }
    console.error(e);
    return submission.reply({ formErrors: ["不明なエラーが発生しました"] });
  }
}

export async function updateRoomAction(_prev: unknown, formData: FormData) {
  const submission = parseWithZod(formData, { schema: updateRoomSchema });
  if (submission.status !== "success") {
    return submission.reply();
  }

  try {
    const { id, ...fields } = submission.value;
    await internalApi<void>(`/admin/rooms/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: { ...fields, updateDescription: fields.description !== undefined },
    });
    return submission.reply();
  } catch (e) {
    if (e instanceof InternalApiError) {
      if (e.status === 404) return submission.reply();
      if (e.code === "accessKey") {
        return submission.reply({ fieldErrors: { accessKey: ["指定されたキーは既に使用されています"] } });
      }
    }
    console.error(e);
    return submission.reply({ formErrors: ["不明なエラーが発生しました"] });
  }
}
