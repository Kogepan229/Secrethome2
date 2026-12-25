WITH matching_contents AS (
    SELECT c.id, c.room_id, c.title, c.thumbnail_id, c.created_at
    FROM contents c
    WHERE c.room_id = $1 AND c.status = 'available'
      AND (
          cardinality($2::text[]) = 0 OR c.id IN (
              SELECT ct.content_id
              FROM content_tags_table ct
              JOIN tags t ON t.id = ct.tag_id
              JOIN tag_groups tg ON tg.id = t.group_id
              WHERE tg.room_id = $1 AND t.id = ANY($2)
              GROUP BY ct.content_id
              HAVING count(*) = cardinality($2)
          )
      )
), page_count AS (
    SELECT greatest(1, (count(*) + $4::bigint - 1) / $4) AS total_pages
    FROM matching_contents
), pagination AS (
    SELECT total_pages, least($3::bigint, total_pages) AS current_page
    FROM page_count
), page_contents AS (
    SELECT *
    FROM matching_contents
    ORDER BY created_at DESC, id DESC
    LIMIT $4 OFFSET (SELECT (current_page - 1) * $4 FROM pagination)
)
SELECT json_build_object(
    'currentPage', current_page,
    'totalPages', total_pages,
    'filterTagNames', ARRAY(
        SELECT coalesce(room_tags.name, '不明なタグ')
        FROM unnest($2) WITH ORDINALITY AS selected(id, position)
        LEFT JOIN (
            SELECT t.id, t.name
            FROM tags t
            JOIN tag_groups tg ON tg.id = t.group_id
            WHERE tg.room_id = $1
        ) room_tags ON room_tags.id = selected.id
        ORDER BY selected.position
    ),
    'items', coalesce((
        SELECT json_agg(json_build_object(
            'id', c.id,
            'roomId', c.room_id,
            'title', c.title,
            'thumbnailId', c.thumbnail_id,
            'tags', coalesce(content_tags.tags, '[]'::json)
        ) ORDER BY c.created_at DESC, c.id DESC)
        FROM page_contents c
        LEFT JOIN LATERAL (
            SELECT json_agg(json_build_object(
                'id', t.id, 'name', t.name, 'groupId', t.group_id
            ) ORDER BY tg."order", ct."order") AS tags
            FROM content_tags_table ct
            JOIN tags t ON t.id = ct.tag_id
            JOIN tag_groups tg ON tg.id = t.group_id
            WHERE ct.content_id = c.id AND tg.room_id = $1
        ) content_tags ON true
    ), '[]'::json)
)::text
FROM pagination
