CREATE TYPE public.content_status_type AS ENUM ('processing', 'available', 'deleted', 'error');

CREATE TYPE public.media_kind AS ENUM ('video', 'image', 'thumbnail');

CREATE TYPE public.room_type AS ENUM ('video', 'image');

CREATE TYPE public.upload_operation AS ENUM ('create', 'update');

CREATE TYPE public.upload_part_kind AS ENUM ('video_chunk', 'thumbnail', 'image');

CREATE TYPE public.upload_session_state AS ENUM ('uploading', 'queued', 'processing', 'completed', 'failed', 'cancelled');

CREATE TABLE public.admin (
    password text NOT NULL
);

CREATE TABLE public.rooms (
    id text NOT NULL,
    name text NOT NULL,
    description text,
    custom_description_list jsonb DEFAULT '[]'::jsonb,
    room_type public.room_type NOT NULL,
    access_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT rooms_access_key_unique UNIQUE (access_key),
    CONSTRAINT rooms_pkey PRIMARY KEY (id)
);

CREATE TABLE public.media_assets (
    id text NOT NULL,
    kind public.media_kind NOT NULL,
    original_name text NOT NULL,
    mime_type text NOT NULL,
    byte_size bigint NOT NULL,
    sha256 text NOT NULL,
    storage_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_assets_byte_size_positive CHECK (byte_size > 0),
    CONSTRAINT media_assets_pkey PRIMARY KEY (id),
    CONSTRAINT media_assets_storage_key_unique UNIQUE (storage_key)
);

CREATE TABLE public.tag_groups (
    id text NOT NULL,
    room_id text NOT NULL,
    name text NOT NULL,
    description text,
    "order" serial,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tag_groups_pkey PRIMARY KEY (id),
    CONSTRAINT tag_groups_room_id_name_unique UNIQUE (room_id, name),
    CONSTRAINT tag_groups_room_id_order_unique UNIQUE (room_id, "order"),
    CONSTRAINT tag_groups_room_id_rooms_id_fk FOREIGN KEY (room_id) REFERENCES public.rooms(id)
);

CREATE TABLE public.tags (
    id text NOT NULL,
    group_id text NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tags_group_id_name_unique UNIQUE (group_id, name),
    CONSTRAINT tags_pkey PRIMARY KEY (id),
    CONSTRAINT tags_group_id_tag_groups_id_fk FOREIGN KEY (group_id) REFERENCES public.tag_groups(id)
);

CREATE TABLE public.contents (
    id text NOT NULL,
    room_id text NOT NULL,
    title text NOT NULL,
    description text,
    thumbnail_id text,
    status public.content_status_type NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT contents_pkey PRIMARY KEY (id),
    CONSTRAINT contents_room_id_rooms_id_fk FOREIGN KEY (room_id) REFERENCES public.rooms(id),
    CONSTRAINT contents_thumbnail_id_media_assets_id_fk FOREIGN KEY (thumbnail_id) REFERENCES public.media_assets(id)
);

CREATE TABLE public.content_images_table (
    content_id text NOT NULL,
    index serial,
    asset_id text NOT NULL,
    CONSTRAINT content_images_table_asset_id_unique UNIQUE (asset_id),
    CONSTRAINT content_images_table_content_id_index_pk PRIMARY KEY (content_id, index),
    CONSTRAINT content_images_table_asset_id_media_assets_id_fk FOREIGN KEY (asset_id) REFERENCES public.media_assets(id),
    CONSTRAINT content_images_table_content_id_contents_id_fk FOREIGN KEY (content_id) REFERENCES public.contents(id) ON DELETE CASCADE
);

CREATE TABLE public.content_video_table (
    content_id text NOT NULL,
    asset_id text NOT NULL,
    CONSTRAINT content_video_table_asset_id_unique UNIQUE (asset_id),
    CONSTRAINT content_video_table_pkey PRIMARY KEY (content_id),
    CONSTRAINT content_video_table_asset_id_media_assets_id_fk FOREIGN KEY (asset_id) REFERENCES public.media_assets(id),
    CONSTRAINT content_video_table_content_id_contents_id_fk FOREIGN KEY (content_id) REFERENCES public.contents(id) ON DELETE CASCADE
);

CREATE TABLE public.content_tags_table (
    content_id text NOT NULL,
    tag_id text NOT NULL,
    "order" serial,
    CONSTRAINT content_tags_table_content_id_order_unique UNIQUE (content_id, "order"),
    CONSTRAINT content_tags_table_content_id_tag_id_pk PRIMARY KEY (content_id, tag_id),
    CONSTRAINT content_tags_table_content_id_contents_id_fk FOREIGN KEY (content_id) REFERENCES public.contents(id) ON DELETE CASCADE,
    CONSTRAINT content_tags_table_tag_id_tags_id_fk FOREIGN KEY (tag_id) REFERENCES public.tags(id) ON DELETE CASCADE
);

CREATE TABLE public.custom_descriptions (
    id text NOT NULL,
    content_id text NOT NULL,
    description text NOT NULL,
    CONSTRAINT custom_descriptions_id_content_id_unique UNIQUE (id, content_id),
    CONSTRAINT custom_descriptions_pkey PRIMARY KEY (id),
    CONSTRAINT custom_descriptions_content_id_contents_id_fk FOREIGN KEY (content_id) REFERENCES public.contents(id)
);

CREATE TABLE public.upload_sessions (
    id text NOT NULL,
    operation public.upload_operation NOT NULL,
    room_id text NOT NULL,
    target_content_id text,
    result_content_id text NOT NULL,
    media_type public.room_type NOT NULL,
    state public.upload_session_state DEFAULT 'uploading' NOT NULL,
    phase text DEFAULT 'ファイルを送信中' NOT NULL,
    title text NOT NULL,
    description text,
    expected_bytes bigint DEFAULT 0 NOT NULL,
    uploaded_bytes bigint DEFAULT 0 NOT NULL,
    error_code text,
    error_message text,
    retryable boolean DEFAULT false NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    processing_progress integer DEFAULT 0 NOT NULL,
    expected_source_sha256 text,
    CONSTRAINT upload_sessions_bytes_check CHECK (expected_bytes >= 0 AND uploaded_bytes >= 0),
    CONSTRAINT upload_sessions_operation_target_check CHECK (
        (operation = 'create' AND target_content_id IS NULL)
        OR (operation = 'update' AND target_content_id IS NOT NULL)
    ),
    CONSTRAINT upload_sessions_processing_progress_check CHECK (processing_progress BETWEEN 0 AND 100),
    CONSTRAINT upload_sessions_pkey PRIMARY KEY (id),
    CONSTRAINT upload_sessions_room_id_rooms_id_fk FOREIGN KEY (room_id) REFERENCES public.rooms(id),
    CONSTRAINT upload_sessions_target_content_id_contents_id_fk FOREIGN KEY (target_content_id) REFERENCES public.contents(id) ON DELETE CASCADE
);

CREATE TABLE public.upload_parts (
    id text NOT NULL,
    session_id text NOT NULL,
    kind public.upload_part_kind NOT NULL,
    index integer NOT NULL,
    client_id text,
    original_name text,
    mime_type text NOT NULL,
    expected_size bigint NOT NULL,
    expected_sha256 text NOT NULL,
    uploaded_size bigint DEFAULT 0 NOT NULL,
    stored boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT upload_parts_expected_size_positive CHECK (expected_size > 0),
    CONSTRAINT upload_parts_uploaded_size_check CHECK (uploaded_size >= 0 AND uploaded_size <= expected_size),
    CONSTRAINT upload_parts_pkey PRIMARY KEY (id),
    CONSTRAINT upload_parts_session_id_kind_index_unique UNIQUE (session_id, kind, index),
    CONSTRAINT upload_parts_session_id_upload_sessions_id_fk FOREIGN KEY (session_id) REFERENCES public.upload_sessions(id) ON DELETE CASCADE
);

CREATE TABLE public.upload_session_tags (
    session_id text NOT NULL,
    tag_id text NOT NULL,
    "order" integer NOT NULL,
    CONSTRAINT upload_session_tags_session_id_order_unique UNIQUE (session_id, "order"),
    CONSTRAINT upload_session_tags_session_id_tag_id_pk PRIMARY KEY (session_id, tag_id),
    CONSTRAINT upload_session_tags_session_id_upload_sessions_id_fk FOREIGN KEY (session_id) REFERENCES public.upload_sessions(id) ON DELETE CASCADE,
    CONSTRAINT upload_session_tags_tag_id_tags_id_fk FOREIGN KEY (tag_id) REFERENCES public.tags(id)
);

CREATE TABLE public.upload_session_images (
    session_id text NOT NULL,
    index integer NOT NULL,
    existing_asset_id text,
    part_id text,
    CONSTRAINT upload_session_images_source_check CHECK (
        (existing_asset_id IS NOT NULL AND part_id IS NULL)
        OR (existing_asset_id IS NULL AND part_id IS NOT NULL)
    ),
    CONSTRAINT upload_session_images_session_id_existing_asset_id_unique UNIQUE (session_id, existing_asset_id),
    CONSTRAINT upload_session_images_session_id_index_pk PRIMARY KEY (session_id, index),
    CONSTRAINT upload_session_images_session_id_part_id_unique UNIQUE (session_id, part_id),
    CONSTRAINT upload_session_images_existing_asset_id_media_assets_id_fk FOREIGN KEY (existing_asset_id) REFERENCES public.media_assets(id),
    CONSTRAINT upload_session_images_part_id_upload_parts_id_fk FOREIGN KEY (part_id) REFERENCES public.upload_parts(id) ON DELETE CASCADE,
    CONSTRAINT upload_session_images_session_id_upload_sessions_id_fk FOREIGN KEY (session_id) REFERENCES public.upload_sessions(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX upload_sessions_one_active_update_idx
    ON public.upload_sessions (target_content_id)
    WHERE target_content_id IS NOT NULL AND state IN ('uploading', 'queued', 'processing');

CREATE INDEX upload_sessions_room_created_idx ON public.upload_sessions (room_id, created_at);
