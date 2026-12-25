SELECT json_build_object(
    'title', c.title,
    'description', c.description,
    'roomType', r.room_type,
    'thumbnailId', c.thumbnail_id,
    'tags', coalesce(CASE WHEN $3::bool THEN (
        SELECT json_agg(json_build_object(
            'id', t.id, 'groupId', t.group_id, 'name', t.name, 'createdAt', t.created_at
        ) ORDER BY ct."order")
        FROM content_tags_table ct
        JOIN tags t ON t.id = ct.tag_id
        WHERE ct.content_id = c.id
    ) END, '[]'::json),
    'images', coalesce(CASE WHEN r.room_type = 'image' THEN (
        SELECT json_agg(json_build_object(
            'assetId', a.id, 'name', a.original_name, 'storageKey', a.storage_key
        ) ORDER BY i."index")
        FROM content_images_table i
        JOIN media_assets a ON a.id = i.asset_id
        WHERE i.content_id = c.id
    ) END, '[]'::json),
    'video', CASE WHEN r.room_type = 'video' THEN (
        SELECT json_build_object('originalName', a.original_name, 'storageKey', a.storage_key)
        FROM content_video_table v
        JOIN media_assets a ON a.id = v.asset_id
        WHERE v.content_id = c.id
    ) END
)::text
FROM contents c
JOIN rooms r ON r.id = c.room_id
WHERE c.room_id = $1 AND c.id = $2 AND c.status = 'available'
