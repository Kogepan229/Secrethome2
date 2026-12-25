use actix_web::{HttpResponse, get, http::header::ContentType, web};
use sqlx::PgPool;
use std::collections::HashSet;

use crate::error::AppError;

const PAGE_SIZE: i64 = 20;

#[get("/internal/rooms/{room_id}/contents")]
pub async fn list_contents(
    pool: web::Data<PgPool>,
    room_id: web::Path<String>,
    query: web::Query<Vec<(String, String)>>,
) -> Result<HttpResponse, AppError> {
    let mut page = 1;
    let mut tag_ids = Vec::new();
    let mut seen_tags = HashSet::new();
    for (key, value) in query.iter() {
        match key.as_str() {
            "page" => page = value.parse::<i64>().unwrap_or(1).max(1),
            "tags" if !value.is_empty() && seen_tags.insert(value) => tag_ids.push(value.as_str()),
            _ => {}
        }
    }

    let body: String = sqlx::query_scalar(include_str!("contents_page.sql"))
        .bind(room_id.as_str())
        .bind(&tag_ids[..])
        .bind(page)
        .bind(PAGE_SIZE)
        .fetch_one(pool.get_ref())
        .await?;

    Ok(HttpResponse::Ok()
        .content_type(ContentType::json())
        .body(body))
}

#[get("/internal/rooms/{room_id}/contents/tag-counts")]
pub async fn list_contents_tag_counts(
    pool: web::Data<PgPool>,
    room_id: web::Path<String>,
) -> Result<HttpResponse, AppError> {
    let body: String = sqlx::query_scalar(include_str!("contents_tag_counts.sql"))
        .bind(room_id.as_str())
        .fetch_one(pool.get_ref())
        .await?;

    Ok(HttpResponse::Ok()
        .content_type(ContentType::json())
        .body(body))
}

#[derive(serde::Deserialize)]
struct DetailOptions {
    #[serde(default)]
    edit: bool,
}

#[get("/internal/rooms/{room_id}/contents/detail/{content_id}")]
pub async fn get_content_detail(
    pool: web::Data<PgPool>,
    path: web::Path<(String, String)>,
    options: web::Query<DetailOptions>,
) -> Result<HttpResponse, AppError> {
    let (room_id, content_id) = path.into_inner();
    let body: Option<String> = sqlx::query_scalar(include_str!("content_detail.sql"))
        .bind(room_id)
        .bind(content_id)
        .bind(options.edit)
        .fetch_optional(pool.get_ref())
        .await?;

    Ok(match body {
        Some(body) => HttpResponse::Ok()
            .content_type(ContentType::json())
            .body(body),
        None => HttpResponse::NotFound().finish(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use actix_web::{App, test};
    use serde_json::Value;

    #[sqlx::test(migrations = "../main/drizzle")]
    async fn serves_detail_media_in_order_and_checks_visibility(pool: PgPool) -> sqlx::Result<()> {
        sqlx::raw_sql(
            r#"
            INSERT INTO rooms (id, name, room_type, access_key)
            VALUES ('images', 'Images', 'image', 'images'), ('videos', 'Videos', 'video', 'videos');
            INSERT INTO contents (id, room_id, title, status)
            VALUES ('album', 'images', 'Album', 'available'), ('clip', 'videos', 'Clip', 'available'),
                   ('hidden', 'images', 'Hidden', 'processing');
            INSERT INTO media_assets (id, kind, original_name, mime_type, byte_size, sha256, storage_key)
            VALUES ('a', 'image', 'A.webp', 'image/webp', 1, 'fixture', 'image/a.webp'),
                   ('b', 'image', 'B.webp', 'image/webp', 1, 'fixture', 'image/b.webp'),
                   ('clip', 'video', 'Clip.mov', 'video/mp4', 1, 'fixture', 'video/clip.mp4');
            INSERT INTO content_images_table (content_id, asset_id, "index")
            VALUES ('album', 'a', 1), ('album', 'b', 0);
            INSERT INTO content_video_table (content_id, asset_id) VALUES ('clip', 'clip');
            "#,
        )
        .execute(&pool)
        .await?;
        let app = test::init_service(
            App::new()
                .app_data(web::Data::new(pool))
                .service(get_content_detail),
        )
        .await;

        let image_request = test::TestRequest::get()
            .uri("/internal/rooms/images/contents/detail/album")
            .to_request();
        let image: Value = test::call_and_read_body_json(&app, image_request).await;
        assert_eq!(image["roomType"], "image");
        assert_eq!(
            image["images"],
            serde_json::json!([
                {"assetId": "b", "name": "B.webp", "storageKey": "image/b.webp"},
                {"assetId": "a", "name": "A.webp", "storageKey": "image/a.webp"}
            ])
        );
        assert!(image["video"].is_null());

        let video_request = test::TestRequest::get()
            .uri("/internal/rooms/videos/contents/detail/clip")
            .to_request();
        let video: Value = test::call_and_read_body_json(&app, video_request).await;
        assert_eq!(video["roomType"], "video");
        assert_eq!(video["images"], serde_json::json!([]));
        assert_eq!(
            video["video"],
            serde_json::json!({"originalName": "Clip.mov", "storageKey": "video/clip.mp4"})
        );

        for path in [
            "/internal/rooms/videos/contents/detail/album",
            "/internal/rooms/images/contents/detail/hidden",
            "/internal/rooms/images/contents/detail/missing",
        ] {
            let request = test::TestRequest::get().uri(path).to_request();
            let response = test::call_service(&app, request).await;
            assert_eq!(response.status(), actix_web::http::StatusCode::NOT_FOUND);
        }
        Ok(())
    }

    #[sqlx::test(migrations = "../main/drizzle")]
    async fn counts_available_room_contents_and_keeps_unused_tags(
        pool: PgPool,
    ) -> sqlx::Result<()> {
        sqlx::raw_sql(
            r#"
            INSERT INTO rooms (id, name, room_type, access_key)
            VALUES ('room', 'Room', 'image', 'room'), ('other', 'Other', 'image', 'other');
            INSERT INTO tag_groups (id, room_id, name, "order")
            VALUES ('first', 'room', 'First', 1), ('second', 'room', 'Second', 2),
                   ('empty', 'room', 'Empty', 3), ('foreign', 'other', 'Foreign', 1);
            INSERT INTO tags (id, group_id, name)
            VALUES ('a', 'first', 'A'), ('b', 'first', 'B'), ('c', 'first', 'C'),
                   ('d', 'second', 'D'), ('foreign', 'foreign', 'Foreign');
            INSERT INTO contents (id, room_id, title, status)
            VALUES ('visible', 'room', 'Visible', 'available'), ('hidden', 'room', 'Hidden', 'processing'),
                   ('other', 'other', 'Other', 'available');
            INSERT INTO content_tags_table (content_id, tag_id, "order")
            VALUES ('visible', 'b', 1), ('visible', 'foreign', 2), ('hidden', 'a', 1), ('other', 'c', 1);
            "#,
        )
        .execute(&pool)
        .await?;
        let app = test::init_service(
            App::new()
                .app_data(web::Data::new(pool))
                .service(list_contents_tag_counts),
        )
        .await;

        let request = test::TestRequest::get()
            .uri("/internal/rooms/room/contents/tag-counts")
            .to_request();
        let groups: Value = test::call_and_read_body_json(&app, request).await;
        assert_eq!(
            groups,
            serde_json::json!([
                {"id": "first", "name": "First", "tags": [
                    {"id": "b", "name": "B", "count": 1},
                    {"id": "a", "name": "A", "count": 0},
                    {"id": "c", "name": "C", "count": 0}
                ]},
                {"id": "second", "name": "Second", "tags": [{"id": "d", "name": "D", "count": 0}]}
            ])
        );
        Ok(())
    }

    #[sqlx::test(migrations = "../main/drizzle")]
    async fn lists_room_contents_with_all_selected_tags_and_clamped_pagination(
        pool: PgPool,
    ) -> sqlx::Result<()> {
        sqlx::raw_sql(
            r#"
            INSERT INTO rooms (id, name, room_type, access_key)
            VALUES ('room', 'Room', 'image', 'room'), ('other', 'Other', 'image', 'other');
            INSERT INTO tag_groups (id, room_id, name, "order")
            VALUES ('group', 'room', 'Group', 1), ('foreign', 'other', 'Foreign', 1);
            INSERT INTO tags (id, group_id, name)
            VALUES ('a', 'group', 'A'), ('b', 'group', 'B'), ('foreign', 'foreign', 'Foreign');
            INSERT INTO contents (id, room_id, title, status, created_at)
            SELECT 'item-' || lpad(i::text, 2, '0'), 'room', 'Item', 'available', '2025-01-01'
            FROM generate_series(1, 22) i;
            INSERT INTO contents (id, room_id, title, status)
            VALUES ('processing', 'room', 'Processing', 'processing'), ('other', 'other', 'Other', 'available');
            INSERT INTO content_tags_table (content_id, tag_id, "order")
            SELECT id, 'a', 2 FROM contents;
            INSERT INTO content_tags_table (content_id, tag_id, "order")
            SELECT id, 'b', 1 FROM contents WHERE id <> 'item-22';
            INSERT INTO content_tags_table (content_id, tag_id, "order")
            VALUES ('item-01', 'foreign', 3);
            "#,
        )
        .execute(&pool)
        .await?;
        let app = test::init_service(
            App::new()
                .app_data(web::Data::new(pool))
                .service(list_contents),
        )
        .await;

        let request = test::TestRequest::get()
            .uri("/internal/rooms/room/contents?tags=a&tags=b&tags=a&page=99")
            .to_request();
        let page: Value = test::call_and_read_body_json(&app, request).await;
        assert_eq!(page["currentPage"], 2);
        assert_eq!(page["totalPages"], 2);
        assert_eq!(page["filterTagNames"], serde_json::json!(["A", "B"]));
        assert_eq!(
            page["items"],
            serde_json::json!([{
                "id": "item-01", "roomId": "room", "title": "Item", "thumbnailId": null,
                "tags": [
                    {"id": "b", "name": "B", "groupId": "group"},
                    {"id": "a", "name": "A", "groupId": "group"}
                ]
            }])
        );

        let request = test::TestRequest::get()
            .uri("/internal/rooms/room/contents?tags=foreign&tags=b&page=99")
            .to_request();
        let page: Value = test::call_and_read_body_json(&app, request).await;
        assert_eq!(
            page,
            serde_json::json!({
                "currentPage": 1, "totalPages": 1, "items": [], "filterTagNames": ["不明なタグ", "B"]
            })
        );
        Ok(())
    }
}
