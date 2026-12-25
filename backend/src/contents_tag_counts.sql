WITH tag_counts AS (
    SELECT tg.id AS group_id, tg.name AS group_name, tg."order" AS group_order,
           t.id, t.name, count(c.id) AS count
    FROM tag_groups tg
    JOIN tags t ON t.group_id = tg.id
    LEFT JOIN content_tags_table ct ON ct.tag_id = t.id
    LEFT JOIN contents c ON c.id = ct.content_id AND c.room_id = $1 AND c.status = 'available'
    WHERE tg.room_id = $1
    GROUP BY tg.id, t.id
), tag_lists AS (
    SELECT group_id, group_name, group_order,
           json_agg(json_build_object('id', id, 'name', name, 'count', count)
                    ORDER BY count DESC, name, id) AS tags
    FROM tag_counts
    GROUP BY group_id, group_name, group_order
)
SELECT coalesce(
    json_agg(json_build_object('id', group_id, 'name', group_name, 'tags', tags) ORDER BY group_order),
    '[]'::json
)::text
FROM tag_lists
