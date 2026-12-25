ALTER TABLE "upload_parts" ALTER COLUMN "expected_sha256" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "upload_sessions" ADD COLUMN "expected_source_sha256" text;