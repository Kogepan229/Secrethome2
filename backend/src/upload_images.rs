use actix_multipart::form::{MultipartForm, tempfile::TempFile, text::Text};
use actix_web::{HttpResponse, Responder, post, web};
use anyhow::{Context, Result};
use sqlx::{Pool, Postgres};
use std::{collections::HashMap, path::Path, sync::LazyLock};
use tokio::{fs::create_dir_all, sync::Mutex};

use crate::{config::CONFIG, error::AppError};

#[derive(Debug, Clone)]
struct UploadInfo {
    total_images: u16,
    uploaded_images: u16,
}

static MAP: LazyLock<Mutex<HashMap<String, UploadInfo>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Debug, MultipartForm)]
struct UploadStart {
    id: Text<String>,
    total_images: Text<u16>,
}

#[post("/file-api/images/upload/start")]
async fn upload_images_start_handler(
    MultipartForm(form): MultipartForm<UploadStart>,
) -> Result<impl Responder, AppError> {
    let mut lock = MAP.lock().await;
    lock.insert(
        form.id.to_string(),
        UploadInfo {
            total_images: *form.total_images,
            uploaded_images: 0,
        },
    );

    Ok(HttpResponse::Ok())
}

#[derive(sqlx::Type)]
#[sqlx(type_name = "content_status_type", rename_all = "lowercase")]
enum ContentStatusType {
    Available,
    Error,
}

#[derive(Debug, MultipartForm)]
struct UploadImage {
    id: Text<String>,
    index: Text<u16>,
    image: TempFile,
}

#[post("/file-api/images/upload/image")]
async fn upload_images_image_handler(
    pool: web::Data<Pool<Postgres>>,
    MultipartForm(form): MultipartForm<UploadImage>,
) -> Result<impl Responder, AppError> {
    {
        let lock = MAP.lock().await;
        if !lock.contains_key(form.id.as_str()) {
            return Ok(HttpResponse::BadRequest().body("Call start api before upload image file"));
        }
    };

    let image_id = cuid2::create_id();

    let images_dir_path = Path::new(&CONFIG.data_dir)
        .join("contents")
        .join("images")
        .join(form.id.as_str());
    create_dir_all(&images_dir_path).await?;

    let image_path = images_dir_path.join(&image_id);
    form.image.file.persist(image_path)?;

    let mut tx = pool.begin().await?;

    let existing_image_id_result = sqlx::query_scalar!(
        "SELECT image_id FROM content_images_table WHERE content_id = $1 AND index = $2",
        form.id.as_str(),
        *form.index as i32
    )
    .fetch_optional(&mut *tx)
    .await?;

    match existing_image_id_result {
        Some(existing_image_id) => {
            sqlx::query!(
                "UPDATE content_images_table SET image_id = $1 WHERE content_id = $2 AND index = $3",
                image_id,
                form.id.as_str(),
                *form.index as i32
            )
            .execute(&mut *tx)
            .await?;

            // Delete old image
            // Move to deleted_images dir
            let existing_image_path = images_dir_path.join(&existing_image_id);
            let deleted_images_dir_base_path =
                CONFIG.data_dir.join("contents").join("deleted_images");
            create_dir_all(&deleted_images_dir_base_path).await?;
            tokio::fs::rename(
                &existing_image_path,
                deleted_images_dir_base_path.join(&existing_image_id),
            )
            .await?;
        }
        None => {
            sqlx::query!(
                "INSERT INTO content_images_table (content_id, image_id, index) VALUES ($1, $2, $3)",
                form.id.as_str(),
                image_id,
                *form.index as i32
            )
            .execute(&mut *tx)
            .await?;
        }
    }

    let mut lock = MAP.lock().await;
    if !lock.contains_key(form.id.as_str()) {
        return Ok(HttpResponse::InternalServerError().body("Cancelled uploading"));
    }
    let info = lock
        .get_mut(form.id.as_str())
        .context("Could not found Upload Info")?;
    info.uploaded_images += 1;

    if info.total_images == info.uploaded_images {
        sqlx::query!(
            "UPDATE contents SET status = $1 WHERE id = $2",
            ContentStatusType::Available as _,
            form.id.as_str()
        )
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
        return Ok(HttpResponse::Created().into());
    }

    tx.commit().await?;
    Ok(HttpResponse::Ok().into())
}
