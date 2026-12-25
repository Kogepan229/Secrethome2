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
    sqlx::query("DELETE FROM tags WHERE id = $1")
        .bind(tag_id.as_str())
        .execute(pool.get_ref())
        .await?;
    Ok(HttpResponse::NoContent().finish())
}
