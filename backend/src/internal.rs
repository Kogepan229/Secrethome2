use actix_web::{HttpResponse, http::header::ContentType};
use sqlx::Error;

use crate::error::AppError;

pub fn json(body: String) -> HttpResponse {
    HttpResponse::Ok()
        .content_type(ContentType::json())
        .body(body)
}

pub fn optional_json(body: Option<String>) -> HttpResponse {
    body.map(json)
        .unwrap_or_else(|| HttpResponse::NotFound().finish())
}

pub fn mutation(
    result: Result<sqlx::postgres::PgQueryResult, Error>,
) -> Result<HttpResponse, AppError> {
    match result {
        Ok(result) if result.rows_affected() == 0 => Ok(HttpResponse::NotFound().finish()),
        Ok(_) => Ok(HttpResponse::NoContent().finish()),
        Err(Error::Database(error)) if error.is_unique_violation() => {
            let code = match error.constraint() {
                Some("rooms_pkey") => "roomId",
                Some("rooms_access_key_unique") => "accessKey",
                Some("tag_groups_room_id_name_unique") => "tagGroupName",
                Some("tags_group_id_name_unique") => "tagName",
                _ => return Err(Error::Database(error).into()),
            };
            Ok(HttpResponse::Conflict().json(serde_json::json!({ "code": code })))
        }
        Err(error) => Err(error.into()),
    }
}
