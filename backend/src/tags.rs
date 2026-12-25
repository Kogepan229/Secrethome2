use actix_web::{HttpResponse, delete, get, post, put, web};
use cuid2::create_id;
use serde::Deserialize;
use sqlx::PgPool;

use crate::{
    error::AppError,
    internal::{json, mutation, optional_json},
};

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(list_tag_groups)
        .service(get_tag_group)
        .service(list_tags)
        .service(list_tags_with_counts)
        .service(create_tag_group)
        .service(update_tag_group)
        .service(create_tag)
        .service(update_tag)
        .service(delete_tag);
}

#[get("/internal/rooms/{room_id}/tag-groups")]
async fn list_tag_groups(
    pool: web::Data<PgPool>,
    room_id: web::Path<String>,
) -> Result<HttpResponse, AppError> {
    let body = sqlx::query_scalar(
        r#"SELECT coalesce(json_agg(json_build_object(
               'id', id, 'roomId', room_id, 'name', name, 'description', description,
               'order', "order", 'createdAt', created_at
           ) ORDER BY "order"), '[]'::json)::text FROM tag_groups WHERE room_id = $1"#,
    )
    .bind(room_id.as_str())
    .fetch_one(pool.get_ref())
    .await?;
    Ok(json(body))
}

#[get("/internal/rooms/{room_id}/tag-groups/{group_id}")]
async fn get_tag_group(
    pool: web::Data<PgPool>,
    path: web::Path<(String, String)>,
) -> Result<HttpResponse, AppError> {
    let (room_id, group_id) = path.into_inner();
    let body = sqlx::query_scalar(
        r#"SELECT json_build_object('id', id, 'roomId', room_id, 'name', name, 'description', description)::text
           FROM tag_groups WHERE room_id = $1 AND id = $2"#,
    ).bind(room_id).bind(group_id).fetch_optional(pool.get_ref()).await?;
    Ok(optional_json(body))
}

#[get("/internal/tag-groups/{group_id}/tags")]
async fn list_tags(
    pool: web::Data<PgPool>,
    group_id: web::Path<String>,
) -> Result<HttpResponse, AppError> {
    let body = sqlx::query_scalar(
        r#"SELECT coalesce(json_agg(json_build_object(
               'id', id, 'groupId', group_id, 'name', name, 'createdAt', created_at
           )), '[]'::json)::text FROM tags WHERE group_id = $1"#,
    )
    .bind(group_id.as_str())
    .fetch_one(pool.get_ref())
    .await?;
    Ok(json(body))
}

#[get("/internal/tag-groups/{group_id}/tags/counts")]
async fn list_tags_with_counts(
    pool: web::Data<PgPool>,
    group_id: web::Path<String>,
) -> Result<HttpResponse, AppError> {
    let body = sqlx::query_scalar(
        r#"SELECT coalesce(json_agg(json_build_object(
               'id', id, 'groupId', group_id, 'name', name, 'createdAt', created_at, 'count', count
           ) ORDER BY count DESC, name), '[]'::json)::text
           FROM (
               SELECT t.id, t.group_id, t.name, t.created_at, count(ct.content_id) AS count
               FROM tags t LEFT JOIN content_tags_table ct ON ct.tag_id = t.id
               WHERE t.group_id = $1 GROUP BY t.id
           ) tags_with_counts"#,
    )
    .bind(group_id.as_str())
    .fetch_one(pool.get_ref())
    .await?;
    Ok(json(body))
}

#[derive(Deserialize)]
struct TagGroupFields {
    name: String,
    description: Option<String>,
}

#[post("/internal/rooms/{room_id}/tag-groups")]
async fn create_tag_group(
    pool: web::Data<PgPool>,
    room_id: web::Path<String>,
    form: web::Json<TagGroupFields>,
) -> Result<HttpResponse, AppError> {
    mutation(
        sqlx::query(
            "INSERT INTO tag_groups (id, room_id, name, description) VALUES ($1, $2, $3, $4)",
        )
        .bind(create_id())
        .bind(room_id.as_str())
        .bind(&form.name)
        .bind(&form.description)
        .execute(pool.get_ref())
        .await,
    )
}

#[put("/internal/rooms/{room_id}/tag-groups/{group_id}")]
async fn update_tag_group(
    pool: web::Data<PgPool>,
    path: web::Path<(String, String)>,
    form: web::Json<TagGroupFields>,
) -> Result<HttpResponse, AppError> {
    let (room_id, group_id) = path.into_inner();
    mutation(
        sqlx::query(
            "UPDATE tag_groups SET name = $3, description = $4 WHERE room_id = $1 AND id = $2",
        )
        .bind(room_id)
        .bind(group_id)
        .bind(&form.name)
        .bind(&form.description)
        .execute(pool.get_ref())
        .await,
    )
}

#[derive(Deserialize)]
struct TagFields {
    name: String,
}

#[post("/internal/tag-groups/{group_id}/tags")]
async fn create_tag(
    pool: web::Data<PgPool>,
    group_id: web::Path<String>,
    form: web::Json<TagFields>,
) -> Result<HttpResponse, AppError> {
    mutation(
        sqlx::query("INSERT INTO tags (id, group_id, name) VALUES ($1, $2, $3)")
            .bind(create_id())
            .bind(group_id.as_str())
            .bind(&form.name)
            .execute(pool.get_ref())
            .await,
    )
}

#[put("/internal/tags/{tag_id}")]
async fn update_tag(
    pool: web::Data<PgPool>,
    tag_id: web::Path<String>,
    form: web::Json<TagFields>,
) -> Result<HttpResponse, AppError> {
    mutation(
        sqlx::query("UPDATE tags SET name = $2 WHERE id = $1")
            .bind(tag_id.as_str())
            .bind(&form.name)
            .execute(pool.get_ref())
            .await,
    )
}

#[delete("/internal/tags/{tag_id}")]
async fn delete_tag(
    pool: web::Data<PgPool>,
    tag_id: web::Path<String>,
) -> Result<HttpResponse, AppError> {
    let result = sqlx::query("DELETE FROM tags WHERE id = $1")
        .bind(tag_id.as_str())
        .execute(pool.get_ref())
        .await;
    match result {
        Ok(_) => Ok(HttpResponse::NoContent().finish()),
        Err(sqlx::Error::Database(error))
            if error.is_foreign_key_violation()
                && matches!(
                    error.constraint(),
                    Some(
                        "content_tags_table_tag_id_tags_id_fk"
                            | "upload_session_tags_tag_id_tags_id_fk"
                    )
                ) =>
        {
            Ok(HttpResponse::Conflict().json(serde_json::json!({ "code": "tagInUse" })))
        }
        Err(error) => Err(error.into()),
    }
}

#[cfg(test)]
mod tests {
    use actix_web::{App, http::StatusCode, test};
    use serde_json::json;
    use tokio::time::{Duration, sleep, timeout};

    use super::*;

    #[sqlx::test(migrations = "./migrations")]
    async fn deletes_only_unreferenced_tags_even_when_an_attachment_is_in_flight(
        pool: PgPool,
    ) -> sqlx::Result<()> {
        sqlx::raw_sql(
            r#"
            INSERT INTO rooms (id, name, room_type, access_key)
            VALUES ('room', 'Room', 'image', 'room');
            INSERT INTO tag_groups (id, room_id, name) VALUES ('group', 'room', 'Group');
            INSERT INTO tags (id, group_id, name)
            VALUES ('free', 'group', 'Free'), ('saved', 'group', 'Saved'), ('pending', 'group', 'Pending');
            INSERT INTO contents (id, room_id, title, status)
            VALUES ('content', 'room', 'Content', 'available');
            INSERT INTO upload_sessions (id, operation, room_id, result_content_id, media_type, title, expires_at)
            VALUES ('upload', 'create', 'room', 'result', 'image', 'Upload', now() + interval '1 hour');
            INSERT INTO upload_session_tags (session_id, tag_id, "order")
            VALUES ('upload', 'pending', 0);
            "#,
        )
        .execute(&pool)
        .await?;
        let app = test::init_service(
            App::new()
                .app_data(web::Data::new(pool.clone()))
                .service(delete_tag),
        )
        .await;

        for _ in 0..2 {
            let request = test::TestRequest::delete()
                .uri("/internal/tags/free")
                .to_request();
            assert_eq!(
                test::call_service(&app, request).await.status(),
                StatusCode::NO_CONTENT
            );
        }
        let free_tag_exists: bool =
            sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM tags WHERE id = 'free')")
                .fetch_one(&pool)
                .await?;
        assert!(!free_tag_exists);
        let request = test::TestRequest::delete()
            .uri("/internal/tags/pending")
            .to_request();
        let response = test::call_service(&app, request).await;
        assert_eq!(response.status(), StatusCode::CONFLICT);
        assert_eq!(
            test::read_body_json::<serde_json::Value, _>(response).await,
            json!({"code": "tagInUse"})
        );

        let mut attachment = pool.begin().await?;
        let writer_pid: i32 = sqlx::query_scalar("SELECT pg_backend_pid()")
            .fetch_one(&mut *attachment)
            .await?;
        sqlx::query(
            "INSERT INTO content_tags_table (content_id, tag_id) VALUES ('content', 'saved')",
        )
        .execute(&mut *attachment)
        .await?;

        let request = test::TestRequest::delete()
            .uri("/internal/tags/saved")
            .to_request();
        let commit_attachment = async {
            timeout(Duration::from_secs(5), async {
                loop {
                    let blocked: bool = sqlx::query_scalar(
                        "SELECT EXISTS (
                            SELECT 1 FROM pg_stat_activity
                            WHERE datname = current_database() AND $1 = ANY(pg_blocking_pids(pid))
                        )",
                    )
                    .bind(writer_pid)
                    .fetch_one(&pool)
                    .await?;
                    if blocked {
                        break Ok::<(), sqlx::Error>(());
                    }
                    sleep(Duration::from_millis(10)).await;
                }
            })
            .await
            .expect("tag deletion did not wait for the attachment transaction")?;
            attachment.commit().await
        };
        let (response, committed) =
            tokio::join!(test::call_service(&app, request), commit_attachment);
        committed?;
        assert_eq!(response.status(), StatusCode::CONFLICT);
        assert_eq!(
            test::read_body_json::<serde_json::Value, _>(response).await,
            json!({"code": "tagInUse"})
        );

        let attached: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM content_tags_table WHERE content_id = 'content' AND tag_id = 'saved')",
        )
        .fetch_one(&pool)
        .await?;
        assert!(attached);
        Ok(())
    }
}
