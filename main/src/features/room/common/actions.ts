"use server";
import { parseWithZod } from "@conform-to/zod/v4";
import { redirect } from "next/navigation";
import { z } from "zod";
import { internalApi, optionalInternalApi } from "@/utils/internalApi";
import { accessRoomSchema } from "./schema";

export async function accessRoomAction(_prev: unknown, formData: FormData) {
  const submission = parseWithZod(formData, { schema: accessRoomSchema });
  if (submission.status !== "success") {
    return submission.reply();
  }

  let roomId: string;
  try {
    const room = await optionalInternalApi<{ id: string }>("/room-access", { method: "POST", body: submission.value });
    if (!room) {
      return submission.reply({ fieldErrors: { accessKey: ["キーが間違っています"] } });
    }
    roomId = room.id;
  } catch (e) {
    console.error(e);
    return submission.reply({ formErrors: ["不明なエラーが発生しました"] });
  }

  redirect(`/${roomId}`);
}

export async function deleteTag(id: string) {
  const parsed = await z.string().safeParseAsync(id);
  if (!parsed.success) return false;

  try {
    await internalApi<void>(`/tags/${encodeURIComponent(parsed.data)}`, { method: "DELETE" });
  } catch (e) {
    console.error(e);
    return false;
  }
  return true;
}
