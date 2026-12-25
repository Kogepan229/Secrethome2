CREATE TYPE "public"."media_kind" AS ENUM('video', 'image', 'thumbnail');--> statement-breakpoint
CREATE TYPE "public"."upload_operation" AS ENUM('create', 'update');--> statement-breakpoint
CREATE TYPE "public"."upload_part_kind" AS ENUM('video_chunk', 'thumbnail', 'image');--> statement-breakpoint
CREATE TYPE "public"."upload_session_state" AS ENUM('uploading', 'queued', 'processing', 'completed', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."video_playback_mode" AS ENUM('hls', 'direct');--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" "media_kind" NOT NULL,
	"original_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" bigint NOT NULL,
	"sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_assets_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "media_assets_byte_size_positive" CHECK ("media_assets"."byte_size" > 0)
);
--> statement-breakpoint
CREATE TABLE "upload_parts" (
	"id" text PRIMARY KEY NOT NULL,
	"session_id" text NOT NULL,
	"kind" "upload_part_kind" NOT NULL,
	"index" integer NOT NULL,
	"client_id" text,
	"original_name" text,
	"mime_type" text NOT NULL,
	"expected_size" bigint NOT NULL,
	"expected_sha256" text,
	"uploaded_size" bigint DEFAULT 0 NOT NULL,
	"stored" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "upload_parts_session_id_kind_index_unique" UNIQUE("session_id","kind","index"),
	CONSTRAINT "upload_parts_expected_size_positive" CHECK ("upload_parts"."expected_size" > 0),
	CONSTRAINT "upload_parts_uploaded_size_check" CHECK ("upload_parts"."uploaded_size" >= 0 AND "upload_parts"."uploaded_size" <= "upload_parts"."expected_size")
);
--> statement-breakpoint
CREATE TABLE "upload_session_images" (
	"session_id" text NOT NULL,
	"index" integer NOT NULL,
	"existing_asset_id" text,
	"part_id" text,
	CONSTRAINT "upload_session_images_session_id_index_pk" PRIMARY KEY("session_id","index"),
	CONSTRAINT "upload_session_images_session_id_existing_asset_id_unique" UNIQUE("session_id","existing_asset_id"),
	CONSTRAINT "upload_session_images_session_id_part_id_unique" UNIQUE("session_id","part_id"),
	CONSTRAINT "upload_session_images_source_check" CHECK (("upload_session_images"."existing_asset_id" IS NOT NULL AND "upload_session_images"."part_id" IS NULL) OR ("upload_session_images"."existing_asset_id" IS NULL AND "upload_session_images"."part_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "upload_session_tags" (
	"session_id" text NOT NULL,
	"tag_id" text NOT NULL,
	"order" integer NOT NULL,
	CONSTRAINT "upload_session_tags_session_id_tag_id_pk" PRIMARY KEY("session_id","tag_id"),
	CONSTRAINT "upload_session_tags_session_id_order_unique" UNIQUE("session_id","order")
);
--> statement-breakpoint
CREATE TABLE "upload_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"operation" "upload_operation" NOT NULL,
	"room_id" text NOT NULL,
	"target_content_id" text,
	"result_content_id" text NOT NULL,
	"media_type" "room_type" NOT NULL,
	"state" "upload_session_state" DEFAULT 'uploading' NOT NULL,
	"phase" text DEFAULT 'ファイルを送信中' NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"expected_bytes" bigint DEFAULT 0 NOT NULL,
	"uploaded_bytes" bigint DEFAULT 0 NOT NULL,
	"error_code" text,
	"error_message" text,
	"retryable" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "upload_sessions_operation_target_check" CHECK (("upload_sessions"."operation" = 'create' AND "upload_sessions"."target_content_id" IS NULL) OR ("upload_sessions"."operation" = 'update' AND "upload_sessions"."target_content_id" IS NOT NULL)),
	CONSTRAINT "upload_sessions_bytes_check" CHECK ("upload_sessions"."expected_bytes" >= 0 AND "upload_sessions"."uploaded_bytes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "content_images_table" ALTER COLUMN "index" SET DATA TYPE integer;--> statement-breakpoint
ALTER TABLE "content_video_table" ADD PRIMARY KEY ("content_id");--> statement-breakpoint
ALTER TABLE "content_images_table" ADD COLUMN "asset_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "content_video_table" ADD COLUMN "asset_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "content_video_table" ADD COLUMN "playback_mode" "video_playback_mode" NOT NULL;--> statement-breakpoint
ALTER TABLE "upload_parts" ADD CONSTRAINT "upload_parts_session_id_upload_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."upload_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_session_images" ADD CONSTRAINT "upload_session_images_session_id_upload_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."upload_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_session_images" ADD CONSTRAINT "upload_session_images_existing_asset_id_media_assets_id_fk" FOREIGN KEY ("existing_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_session_images" ADD CONSTRAINT "upload_session_images_part_id_upload_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."upload_parts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_session_tags" ADD CONSTRAINT "upload_session_tags_session_id_upload_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."upload_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_session_tags" ADD CONSTRAINT "upload_session_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_target_content_id_contents_id_fk" FOREIGN KEY ("target_content_id") REFERENCES "public"."contents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "upload_sessions_room_created_idx" ON "upload_sessions" USING btree ("room_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "upload_sessions_one_active_update_idx" ON "upload_sessions" USING btree ("target_content_id") WHERE "upload_sessions"."target_content_id" IS NOT NULL AND "upload_sessions"."state" IN ('uploading', 'queued', 'processing');--> statement-breakpoint
ALTER TABLE "content_images_table" ADD CONSTRAINT "content_images_table_asset_id_media_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."media_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_video_table" ADD CONSTRAINT "content_video_table_asset_id_media_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."media_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contents" ADD CONSTRAINT "contents_thumbnail_id_media_assets_id_fk" FOREIGN KEY ("thumbnail_id") REFERENCES "public"."media_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_images_table" DROP COLUMN "image_id";--> statement-breakpoint
ALTER TABLE "content_video_table" DROP COLUMN "video_id";--> statement-breakpoint
ALTER TABLE "content_images_table" ADD CONSTRAINT "content_images_table_asset_id_unique" UNIQUE("asset_id");--> statement-breakpoint
ALTER TABLE "content_video_table" ADD CONSTRAINT "content_video_table_asset_id_unique" UNIQUE("asset_id");
