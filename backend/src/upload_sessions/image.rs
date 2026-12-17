use super::PreparedAsset;
use super::repository::{apply_content_and_tags, complete_session, insert_asset};
use super::storage::{remove_storage_key, session_part_path, trash_storage_key};
use crate::{
    config::CONFIG,
    filehash::{copy_files_hashed, hash_file},
};
use anyhow::{Context, Result, bail};
use cuid2::create_id;
use image::{ImageFormat, ImageReader};
use sqlx::{Pool, Postgres, Row};
use std::{
    collections::HashSet,
    io::BufReader,
    path::{Path, PathBuf},
};
use tokio::fs;

pub(super) fn image_format_info(format: ImageFormat) -> Option<(&'static str, &'static str)> {
    match format {
        ImageFormat::Jpeg => Some(("jpg", "image/jpeg")),
        ImageFormat::Png => Some(("png", "image/png")),
        ImageFormat::WebP => Some(("webp", "image/webp")),
        ImageFormat::Gif => Some(("gif", "image/gif")),
        _ => None,
    }
}

pub(super) async fn detect_image_format(
    source_path: PathBuf,
) -> Result<(ImageFormat, &'static str)> {
    let format = tokio::task::spawn_blocking(move || -> Result<ImageFormat> {
        let reader = ImageReader::new(BufReader::new(std::fs::File::open(source_path)?))
            .with_guessed_format()?;
        reader.format().context("Could not detect image format")
    })
    .await??;
    let (_, mime_type) = image_format_info(format).context("Unsupported image format")?;
    Ok((format, mime_type))
}

pub(super) async fn prepare_image_asset(
    session_id: &str,
    part_id: &str,
    original_name: &str,
    declared_mime: &str,
) -> Result<PreparedAsset> {
    let source_path = session_part_path(session_id, part_id);
    let (format, _) = detect_image_format(source_path.clone()).await?;
    let (extension, detected_mime) =
        image_format_info(format).context("Unsupported image format")?;
    if detected_mime != declared_mime {
        bail!("Declared image MIME does not match file contents");
    }
    let asset_id = create_id();
    let storage_key = format!("images/{asset_id}/source.{extension}");
    let final_path = CONFIG.data_dir.join("contents").join(&storage_key);
    let result: Result<PreparedAsset> = async {
        fs::create_dir_all(final_path.parent().context("image asset parent")?).await?;
        let (sha256, byte_size) =
            copy_files_hashed(vec![source_path.clone()], final_path.clone()).await?;
        Ok(PreparedAsset {
            id: asset_id,
            kind: "image",
            original_name: original_name.to_string(),
            mime_type: detected_mime.to_string(),
            byte_size: byte_size as i64,
            sha256,
            storage_key: storage_key.clone(),
            path: final_path.clone(),
        })
    }
    .await;
    if result.is_err() {
        remove_storage_key(&storage_key).await;
    }
    result
}

pub(super) async fn prepare_thumbnail(source: &Path) -> Result<PreparedAsset> {
    let asset_id = create_id();
    let storage_key = format!("thumbnail/{asset_id}.webp");
    let final_path = CONFIG.data_dir.join("contents").join(&storage_key);
    let result: Result<PreparedAsset> = async {
        fs::create_dir_all(final_path.parent().context("thumbnail parent")?).await?;
        let source = source.to_path_buf();
        let destination = final_path.clone();
        tokio::task::spawn_blocking(move || -> Result<()> {
            ImageReader::open(source)?
                .with_guessed_format()?
                .decode()?
                .thumbnail(1920, 1080)
                .save_with_format(destination, ImageFormat::WebP)?;
            Ok(())
        })
        .await??;
        let metadata = fs::metadata(&final_path).await?;
        let sha256 = hash_file(final_path.clone()).await?;
        Ok(PreparedAsset {
            id: asset_id,
            kind: "thumbnail",
            original_name: "thumbnail.webp".to_string(),
            mime_type: "image/webp".to_string(),
            byte_size: metadata.len() as i64,
            sha256,
            storage_key: storage_key.clone(),
            path: final_path.clone(),
        })
    }
    .await;
    if result.is_err() {
        remove_storage_key(&storage_key).await;
    }
    result
}

pub(super) async fn process_image_session(pool: &Pool<Postgres>, session_id: &str) -> Result<()> {
    let rows = sqlx::query(
        "SELECT usi.\"index\", usi.existing_asset_id, usi.part_id,
                p.original_name, p.mime_type, ma.storage_key
         FROM upload_session_images usi
         LEFT JOIN upload_parts p ON p.id = usi.part_id
         LEFT JOIN media_assets ma ON ma.id = usi.existing_asset_id
         WHERE usi.session_id = $1 ORDER BY usi.\"index\"",
    )
    .bind(session_id)
    .fetch_all(pool)
    .await?;
    if rows.is_empty() {
        bail!("Image manifest is empty");
    }

    let mut prepared_assets = Vec::new();
    let mut prepared_thumbnail = None;
    let mut final_asset_ids = Vec::new();
    let mut first_image_path = None;
    let result: Result<()> = async {
        for row in rows {
            let existing_asset_id: Option<String> = row.get("existing_asset_id");
            if let Some(asset_id) = existing_asset_id {
                let storage_key: String = row.get("storage_key");
                if first_image_path.is_none() {
                    first_image_path = Some(CONFIG.data_dir.join("contents").join(storage_key));
                }
                final_asset_ids.push(asset_id);
            } else {
                let part_id: String = row.get("part_id");
                let original_name: String = row.get("original_name");
                let mime_type: String = row.get("mime_type");
                let asset = prepare_image_asset(session_id, &part_id, &original_name, &mime_type).await?;
                if first_image_path.is_none() {
                    first_image_path = Some(asset.path.clone());
                }
                final_asset_ids.push(asset.id.clone());
                prepared_assets.push(asset);
            }
        }
        prepared_thumbnail = Some(
            prepare_thumbnail(first_image_path.as_ref().context("Missing first image")?).await?,
        );
        let thumbnail = prepared_thumbnail.as_ref().context("Missing thumbnail")?;

        let session = sqlx::query(
            "SELECT operation::text AS operation, room_id, result_content_id, title, description
             FROM upload_sessions WHERE id = $1 AND state = 'processing'",
        )
        .bind(session_id)
        .fetch_one(pool)
        .await?;
        let operation: String = session.get("operation");
        let room_id: String = session.get("room_id");
        let content_id: String = session.get("result_content_id");
        let title: String = session.get("title");
        let description: Option<String> = session.get("description");

        let old_rows = sqlx::query(
            "SELECT ma.id, ma.storage_key FROM media_assets ma
             WHERE ma.id = (SELECT thumbnail_id FROM contents WHERE id = $1)
                OR ma.id IN (SELECT asset_id FROM content_images_table WHERE content_id = $1)",
        )
        .bind(&content_id)
        .fetch_all(pool)
        .await?;
        let retained: HashSet<&String> = final_asset_ids.iter().collect();
        let old_assets = old_rows
            .into_iter()
            .filter_map(|row| {
                let id: String = row.get("id");
                (!retained.contains(&id)).then(|| (id, row.get::<String, _>("storage_key")))
            })
            .collect::<Vec<_>>();

        let mut tx = pool.begin().await?;
        for asset in &prepared_assets {
            insert_asset(&mut tx, asset).await?;
        }
        insert_asset(&mut tx, thumbnail).await?;
        apply_content_and_tags(
            &mut tx,
            session_id,
            &operation,
            &content_id,
            &room_id,
            &title,
            &description,
        )
        .await?;
        sqlx::query("DELETE FROM content_images_table WHERE content_id = $1")
            .bind(&content_id)
            .execute(&mut *tx)
            .await?;
        for (index, asset_id) in final_asset_ids.iter().enumerate() {
            sqlx::query(
                "INSERT INTO content_images_table (content_id, asset_id, \"index\") VALUES ($1, $2, $3)",
            )
            .bind(&content_id)
            .bind(asset_id)
            .bind(index as i32)
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query("UPDATE contents SET thumbnail_id = $2 WHERE id = $1")
            .bind(&content_id)
            .bind(&thumbnail.id)
            .execute(&mut *tx)
            .await?;
        if !old_assets.is_empty() {
            let ids = old_assets.iter().map(|(id, _)| id.clone()).collect::<Vec<_>>();
            sqlx::query("DELETE FROM media_assets WHERE id = ANY($1)")
                .bind(ids)
                .execute(&mut *tx)
                .await?;
        }
        complete_session(&mut tx, session_id).await?;
        tx.commit().await?;

        for (_, storage_key) in old_assets {
            trash_storage_key(&storage_key).await;
        }
        Ok(())
    }
    .await;

    if result.is_err() {
        for asset in &prepared_assets {
            remove_storage_key(&asset.storage_key).await;
        }
        if let Some(asset) = &prepared_thumbnail {
            remove_storage_key(&asset.storage_key).await;
        }
    }
    result
}

pub(super) async fn prepare_video_thumbnail(
    pool: &Pool<Postgres>,
    session_id: &str,
) -> Result<Option<PreparedAsset>> {
    let row = sqlx::query(
        "SELECT id, original_name, mime_type FROM upload_parts
         WHERE session_id = $1 AND kind = 'thumbnail'",
    )
    .bind(session_id)
    .fetch_optional(pool)
    .await?;
    let Some(row) = row else {
        return Ok(None);
    };
    let part_id: String = row.get("id");
    let source = session_part_path(session_id, &part_id);
    let declared_mime: String = row.get("mime_type");
    let (_, detected_mime) = detect_image_format(source.clone()).await?;
    if detected_mime != declared_mime {
        bail!("Declared thumbnail MIME does not match file contents");
    }
    let mut thumbnail = prepare_thumbnail(&source).await?;
    thumbnail.original_name = row.get("original_name");
    Ok(Some(thumbnail))
}
