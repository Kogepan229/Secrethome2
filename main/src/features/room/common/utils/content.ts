import { and, eq } from "drizzle-orm";
import { db } from "@/db/db";
import { contentsTable } from "@/db/schema";

export async function getContent(contentId: string) {
  return (
    await db
      .select()
      .from(contentsTable)
      .where(and(eq(contentsTable.id, contentId), eq(contentsTable.status, "available")))
  ).at(0);
}
