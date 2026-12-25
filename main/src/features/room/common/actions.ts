"use server";
import { parseWithZod } from "@conform-to/zod/v4";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db/db";
import { tagsTable } from "@/db/schema";
import { optionalInternalApi } from "@/utils/internalApi";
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
  console.log("ddd");
  const parsed = await z.string().safeParseAsync(id);
  console.log(parsed);
  if (!parsed.success) return false;

  try {
    await db.delete(tagsTable).where(eq(tagsTable.id, parsed.data));
  } catch (e) {
    console.error(e);
    return false;
  }
  return true;
}
