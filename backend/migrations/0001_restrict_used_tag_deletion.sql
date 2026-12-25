ALTER TABLE public.content_tags_table
    DROP CONSTRAINT content_tags_table_tag_id_tags_id_fk,
    ADD CONSTRAINT content_tags_table_tag_id_tags_id_fk
        FOREIGN KEY (tag_id) REFERENCES public.tags(id) ON DELETE RESTRICT;
