import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { CustomDescriptionCategory } from "@/features/admin/types";

export const adminTable = pgTable("admin", {
  password: text("password").notNull(),
});

export const roomTypeEnum = pgEnum("room_type", ["video", "image"]);
export const roomsTable = pgTable("rooms", {
  id: text("id").primaryKey().notNull(),
  name: text("name").notNull(),
  description: text("description"),
  customDescriptionList: jsonb("custom_description_list").$type<CustomDescriptionCategory[]>().default([]),
  roomType: roomTypeEnum("room_type").notNull(),
  accessKey: text("access_key").unique().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
});

export const customDescriptionsTable = pgTable(
  "custom_descriptions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId())
      .notNull(),
    contentId: text("content_id")
      .references(() => contentsTable.id)
      .notNull(),
    description: text("description").notNull(),
  },
  (t) => [unique().on(t.id, t.contentId)],
);

export const tagGroupsTable = pgTable(
  "tag_groups",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId())
      .notNull(),
    roomId: text("room_id")
      .references(() => roomsTable.id)
      .notNull(),
    name: text("name").notNull(),
    description: text("description"),
    order: serial("order").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.roomId, t.name), unique().on(t.roomId, t.order)],
);

export const tagsTable = pgTable(
  "tags",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId())
      .notNull(),
    groupId: text("group_id")
      .references(() => tagGroupsTable.id)
      .notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.groupId, t.name)],
);

export const mediaKindEnum = pgEnum("media_kind", ["video", "image", "thumbnail"]);
export const mediaAssetsTable = pgTable(
  "media_assets",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId())
      .notNull(),
    kind: mediaKindEnum("kind").notNull(),
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type").notNull(),
    byteSize: bigint("byte_size", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").unique().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (t) => [check("media_assets_byte_size_positive", sql`${t.byteSize} > 0`)],
);

export const contentStatusTypeEnum = pgEnum("content_status_type", ["processing", "available", "deleted", "error"]);
export const contentsTable = pgTable("contents", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => createId())
    .notNull(),
  roomId: text("room_id")
    .references(() => roomsTable.id)
    .notNull(),
  title: text("title").notNull(),
  description: text("description"),
  thumbnailId: text("thumbnail_id").references(() => mediaAssetsTable.id),
  status: contentStatusTypeEnum("status")
    .$default(() => "processing")
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .defaultNow()
    .$onUpdate(() => sql`now()`)
    .notNull(),
});

export const contentTagsTable = pgTable(
  "content_tags_table",
  {
    contentId: text("content_id")
      .references(() => contentsTable.id, { onDelete: "cascade" })
      .notNull(),
    tagId: text("tag_id")
      .references(() => tagsTable.id, { onDelete: "cascade" })
      .notNull(),
    order: serial("order").notNull(),
  },
  (t) => [primaryKey({ columns: [t.contentId, t.tagId] }), unique().on(t.contentId, t.order)],
);

export const videoPlaybackModeEnum = pgEnum("video_playback_mode", ["hls", "direct"]);
export const contentVideoTable = pgTable("content_video_table", {
  contentId: text("content_id")
    .primaryKey()
    .references(() => contentsTable.id, { onDelete: "cascade" })
    .notNull(),
  assetId: text("asset_id")
    .references(() => mediaAssetsTable.id)
    .unique()
    .notNull(),
  playbackMode: videoPlaybackModeEnum("playback_mode").notNull(),
});

export const contentImagesTable = pgTable(
  "content_images_table",
  {
    contentId: text("content_id")
      .references(() => contentsTable.id, { onDelete: "cascade" })
      .notNull(),
    assetId: text("asset_id")
      .references(() => mediaAssetsTable.id)
      .unique()
      .notNull(),
    index: integer("index").notNull(),
  },
  (t) => [primaryKey({ columns: [t.contentId, t.index] })],
);

export const uploadOperationEnum = pgEnum("upload_operation", ["create", "update"]);
export const uploadSessionStateEnum = pgEnum("upload_session_state", [
  "uploading",
  "queued",
  "processing",
  "completed",
  "failed",
  "cancelled",
]);
export const uploadPartKindEnum = pgEnum("upload_part_kind", ["video_chunk", "thumbnail", "image"]);

export const uploadSessionsTable = pgTable(
  "upload_sessions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId())
      .notNull(),
    operation: uploadOperationEnum("operation").notNull(),
    roomId: text("room_id")
      .references(() => roomsTable.id)
      .notNull(),
    targetContentId: text("target_content_id").references(() => contentsTable.id, { onDelete: "cascade" }),
    resultContentId: text("result_content_id").notNull(),
    mediaType: roomTypeEnum("media_type").notNull(),
    state: uploadSessionStateEnum("state").default("uploading").notNull(),
    phase: text("phase").default("ファイルを送信中").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    expectedBytes: bigint("expected_bytes", { mode: "number" }).default(0).notNull(),
    expectedSourceSha256: text("expected_source_sha256"),
    uploadedBytes: bigint("uploaded_bytes", { mode: "number" }).default(0).notNull(),
    processingProgress: integer("processing_progress").default(0).notNull(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    retryable: boolean("retryable").default(false).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (t) => [
    index("upload_sessions_room_created_idx").on(t.roomId, t.createdAt),
    uniqueIndex("upload_sessions_one_active_update_idx")
      .on(t.targetContentId)
      .where(sql`${t.targetContentId} IS NOT NULL AND ${t.state} IN ('uploading', 'queued', 'processing')`),
    check(
      "upload_sessions_operation_target_check",
      sql`(${t.operation} = 'create' AND ${t.targetContentId} IS NULL) OR (${t.operation} = 'update' AND ${t.targetContentId} IS NOT NULL)`,
    ),
    check("upload_sessions_bytes_check", sql`${t.expectedBytes} >= 0 AND ${t.uploadedBytes} >= 0`),
    check("upload_sessions_processing_progress_check", sql`${t.processingProgress} BETWEEN 0 AND 100`),
  ],
);

export const uploadSessionTagsTable = pgTable(
  "upload_session_tags",
  {
    sessionId: text("session_id")
      .references(() => uploadSessionsTable.id, { onDelete: "cascade" })
      .notNull(),
    tagId: text("tag_id")
      .references(() => tagsTable.id)
      .notNull(),
    order: integer("order").notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.tagId] }), unique().on(t.sessionId, t.order)],
);

export const uploadPartsTable = pgTable(
  "upload_parts",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId())
      .notNull(),
    sessionId: text("session_id")
      .references(() => uploadSessionsTable.id, { onDelete: "cascade" })
      .notNull(),
    kind: uploadPartKindEnum("kind").notNull(),
    index: integer("index").notNull(),
    clientId: text("client_id"),
    originalName: text("original_name"),
    mimeType: text("mime_type").notNull(),
    expectedSize: bigint("expected_size", { mode: "number" }).notNull(),
    expectedSha256: text("expected_sha256").notNull(),
    uploadedSize: bigint("uploaded_size", { mode: "number" }).default(0).notNull(),
    stored: boolean("stored").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (t) => [
    unique().on(t.sessionId, t.kind, t.index),
    check("upload_parts_expected_size_positive", sql`${t.expectedSize} > 0`),
    check("upload_parts_uploaded_size_check", sql`${t.uploadedSize} >= 0 AND ${t.uploadedSize} <= ${t.expectedSize}`),
  ],
);

export const uploadSessionImagesTable = pgTable(
  "upload_session_images",
  {
    sessionId: text("session_id")
      .references(() => uploadSessionsTable.id, { onDelete: "cascade" })
      .notNull(),
    index: integer("index").notNull(),
    existingAssetId: text("existing_asset_id").references(() => mediaAssetsTable.id),
    partId: text("part_id").references(() => uploadPartsTable.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.index] }),
    unique().on(t.sessionId, t.existingAssetId),
    unique().on(t.sessionId, t.partId),
    check(
      "upload_session_images_source_check",
      sql`(${t.existingAssetId} IS NOT NULL AND ${t.partId} IS NULL) OR (${t.existingAssetId} IS NULL AND ${t.partId} IS NOT NULL)`,
    ),
  ],
);
