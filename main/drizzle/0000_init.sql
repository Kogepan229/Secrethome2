CREATE TYPE "public"."content_status_type" AS ENUM('processing', 'available', 'deleted', 'error');--> statement-breakpoint
CREATE TYPE "public"."room_type" AS ENUM('video', 'image');--> statement-breakpoint
CREATE TABLE "admin" (
	"password" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "content_images_table" (
	"content_id" text NOT NULL,
	"image_id" text NOT NULL,
	"index" serial NOT NULL,
	CONSTRAINT "content_images_table_content_id_index_pk" PRIMARY KEY("content_id","index")
);
--> statement-breakpoint
CREATE TABLE "content_tags_table" (
	"content_id" text NOT NULL,
	"tag_id" text NOT NULL,
	"order" serial NOT NULL,
	CONSTRAINT "content_tags_table_content_id_tag_id_pk" PRIMARY KEY("content_id","tag_id"),
	CONSTRAINT "content_tags_table_content_id_order_unique" UNIQUE("content_id","order")
);
--> statement-breakpoint
CREATE TABLE "content_video_table" (
	"content_id" text NOT NULL,
	"video_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contents" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"thumbnail_id" text,
	"status" "content_status_type" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "custom_descriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"content_id" text NOT NULL,
	"description" text NOT NULL,
	CONSTRAINT "custom_descriptions_id_content_id_unique" UNIQUE("id","content_id")
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"custom_description_list" jsonb DEFAULT '[]'::jsonb,
	"room_type" "room_type" NOT NULL,
	"access_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rooms_access_key_unique" UNIQUE("access_key")
);
--> statement-breakpoint
CREATE TABLE "tag_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"order" serial NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tag_groups_room_id_name_unique" UNIQUE("room_id","name"),
	CONSTRAINT "tag_groups_room_id_order_unique" UNIQUE("room_id","order")
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" text PRIMARY KEY NOT NULL,
	"group_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tags_group_id_name_unique" UNIQUE("group_id","name")
);
--> statement-breakpoint
ALTER TABLE "content_images_table" ADD CONSTRAINT "content_images_table_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_tags_table" ADD CONSTRAINT "content_tags_table_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_tags_table" ADD CONSTRAINT "content_tags_table_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_video_table" ADD CONSTRAINT "content_video_table_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contents" ADD CONSTRAINT "contents_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_descriptions" ADD CONSTRAINT "custom_descriptions_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag_groups" ADD CONSTRAINT "tag_groups_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_group_id_tag_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."tag_groups"("id") ON DELETE no action ON UPDATE no action;