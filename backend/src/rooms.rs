use actix_web::{HttpResponse, get, post, put, web};
use serde::Deserialize;
use sqlx::PgPool;

use crate::{
    error::AppError,
    internal::{json, mutation, optional_json},
};

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(room_exists)
        .service(room_header)
        .service(access_room)
        .service(list_rooms)
        .service(get_room)
        .service(create_room)
        .service(update_room);
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RoomExistsQuery {
    room_id: String,
}

#[get("/api/rooms/exists")]
async fn room_exists(
    pool: web::Data<PgPool>,
    query: web::Query<RoomExistsQuery>,
) -> Result<HttpResponse, AppError> {
    let exists: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM rooms WHERE id = $1)")
        .bind(&query.room_id)
        .fetch_one(pool.get_ref())
        .await?;
    Ok(if exists {
        HttpResponse::NoContent().finish()
    } else {
        HttpResponse::NotFound().finish()
    })
}

#[get("/internal/rooms/{id}/header")]
async fn room_header(
    pool: web::Data<PgPool>,
    id: web::Path<String>,
) -> Result<HttpResponse, AppError> {
    let body = sqlx::query_scalar(
        r#"SELECT json_build_object('id', id, 'name', name, 'roomType', room_type)::text
           FROM rooms WHERE id = $1"#,
    )
    .bind(id.as_str())
    .fetch_optional(pool.get_ref())
    .await?;
    Ok(optional_json(body))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RoomAccess {
    access_key: String,
}

#[post("/internal/room-access")]
async fn access_room(
    pool: web::Data<PgPool>,
    form: web::Json<RoomAccess>,
) -> Result<HttpResponse, AppError> {
    let body = sqlx::query_scalar(
        "SELECT json_build_object('id', id)::text FROM rooms WHERE access_key = $1",
    )
    .bind(&form.access_key)
    .fetch_optional(pool.get_ref())
    .await?;
    Ok(optional_json(body))
}

#[get("/internal/admin/rooms")]
async fn list_rooms(pool: web::Data<PgPool>) -> Result<HttpResponse, AppError> {
    let body = sqlx::query_scalar(
        r#"SELECT coalesce(json_agg(json_build_object(
               'id', id, 'name', name, 'roomType', room_type, 'accessKey', access_key
           ) ORDER BY created_at), '[]'::json)::text FROM rooms"#,
    )
    .fetch_one(pool.get_ref())
    .await?;
    Ok(json(body))
}

#[get("/internal/admin/rooms/{id}")]
async fn get_room(
    pool: web::Data<PgPool>,
    id: web::Path<String>,
) -> Result<HttpResponse, AppError> {
    let body = sqlx::query_scalar(
        r#"SELECT json_build_object('id', id, 'name', name, 'description', description, 'accessKey', access_key, 'roomType', room_type)::text
           FROM rooms WHERE id = $1"#,
    ).bind(id.as_str()).fetch_optional(pool.get_ref()).await?;
    Ok(optional_json(body))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RoomFields {
    name: String,
    description: Option<String>,
    access_key: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewRoom {
    id: String,
    room_type: String,
    #[serde(flatten)]
    fields: RoomFields,
}

#[post("/internal/admin/rooms")]
async fn create_room(
    pool: web::Data<PgPool>,
    form: web::Json<NewRoom>,
) -> Result<HttpResponse, AppError> {
    mutation(sqlx::query("INSERT INTO rooms (id, room_type, name, description, access_key) VALUES ($1, $2::room_type, $3, $4, $5)")
        .bind(&form.id).bind(&form.room_type).bind(&form.fields.name).bind(&form.fields.description).bind(&form.fields.access_key)
        .execute(pool.get_ref()).await)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RoomUpdate {
    #[serde(flatten)]
    fields: RoomFields,
    update_description: bool,
}

#[put("/internal/admin/rooms/{id}")]
async fn update_room(
    pool: web::Data<PgPool>,
    id: web::Path<String>,
    form: web::Json<RoomUpdate>,
) -> Result<HttpResponse, AppError> {
    mutation(sqlx::query("UPDATE rooms SET name = $2, access_key = $3, description = CASE WHEN $5 THEN $4 ELSE description END WHERE id = $1")
        .bind(id.as_str()).bind(&form.fields.name).bind(&form.fields.access_key)
        .bind(&form.fields.description).bind(form.update_description)
        .execute(pool.get_ref()).await)
}
