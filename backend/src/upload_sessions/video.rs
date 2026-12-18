use super::image::prepare_video_thumbnail;
use super::repository::{apply_content_and_tags, complete_session, insert_asset};
use super::storage::{check_disk_space, remove_storage_key, session_part_path, trash_storage_key};
use super::video_mp4::{has_front_index, playback_command, probe_video};
use super::{PreparedAsset, SessionFailure};
use crate::{
    config::CONFIG,
    filehash::{copy_files_hashed, hash_file},
};
use anyhow::{Context, Result, anyhow, bail};
use cuid2::create_id;
use sqlx::{Pool, Postgres, Row};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
};
use tokio::{
    fs,
    io::{AsyncBufReadExt, BufReader as AsyncBufReader},
};

pub(super) struct VideoSource {
    part_paths: Vec<PathBuf>,
    original_name: String,
    mime_type: String,
    expected_sha256: String,
}

pub(super) async fn load_video_source(
    pool: &Pool<Postgres>,
    session_id: &str,
) -> Result<Option<VideoSource>> {
    let rows = sqlx::query(
        "SELECT p.id, p.\"index\", p.original_name, p.mime_type, s.expected_source_sha256
         FROM upload_parts p
         INNER JOIN upload_sessions s ON s.id = p.session_id
         WHERE p.session_id = $1 AND p.kind = 'video_chunk'
         ORDER BY \"index\"",
    )
    .bind(session_id)
    .fetch_all(pool)
    .await?;
    let Some(first) = rows.first() else {
        return Ok(None);
    };
    Ok(Some(VideoSource {
        original_name: first.get("original_name"),
        mime_type: first.get("mime_type"),
        expected_sha256: first
            .get::<Option<String>, _>("expected_source_sha256")
            .context("Missing video SHA-256")?,
        part_paths: rows
            .iter()
            .map(|row| session_part_path(session_id, &row.get::<String, _>("id")))
            .collect(),
    }))
}

pub(super) fn video_container_matches(mime_type: &str, format_name: &str) -> bool {
    match mime_type {
        "video/mp4" | "video/quicktime" => format_name
            .split(',')
            .any(|name| matches!(name, "mov" | "mp4")),
        "video/webm" => format_name.split(',').any(|name| name == "webm"),
        _ => false,
    }
}

pub(super) async fn update_processing(
    pool: &Pool<Postgres>,
    session_id: &str,
    phase: &str,
    progress: i32,
) {
    let _ = sqlx::query(
        "UPDATE upload_sessions SET phase = $2, processing_progress = $3, updated_at = now()
         WHERE id = $1 AND state = 'processing'",
    )
    .bind(session_id)
    .bind(phase)
    .bind(progress)
    .execute(pool)
    .await;
}

async fn convert_video(
    pool: &Pool<Postgres>,
    session_id: &str,
    source: &Path,
    destination: &Path,
    copy_video: bool,
    copy_audio: bool,
    duration: Option<f64>,
) -> Result<(), SessionFailure> {
    let phase = if copy_video && copy_audio {
        "再生用MP4にリマックス中"
    } else {
        "再生用MP4にエンコード中"
    };
    update_processing(pool, session_id, phase, 35).await;

    let ffmpeg_error =
        |error: std::io::Error| SessionFailure::retryable("ffmpeg_failed", error.to_string());
    let mut child = playback_command(source, destination, copy_video, copy_audio)
        .kill_on_drop(true)
        .stdout(Stdio::piped())
        .spawn()
        .map_err(ffmpeg_error)?;
    if let Some(stdout) = child.stdout.take() {
        let mut lines = AsyncBufReader::new(stdout).lines();
        let mut last_progress = 35;
        while let Some(line) = lines.next_line().await.map_err(ffmpeg_error)? {
            let Some(microseconds) = line
                .strip_prefix("out_time_us=")
                .and_then(|value| value.parse::<f64>().ok())
            else {
                continue;
            };
            let Some(duration) = duration else {
                continue;
            };
            let progress = (35.0 + (microseconds / 1_000_000.0 / duration) * 50.0)
                .round()
                .clamp(35.0, 85.0) as i32;
            if progress > last_progress {
                last_progress = progress;
                update_processing(pool, session_id, phase, progress).await;
            }
        }
    }
    let status = child.wait().await.map_err(ffmpeg_error)?;
    if !status.success() {
        return Err(SessionFailure::retryable(
            "ffmpeg_failed",
            format!("再生用MP4の生成に失敗しました（{status}）"),
        ));
    }
    Ok(())
}

async fn prepare_video_asset(
    pool: &Pool<Postgres>,
    session_id: &str,
) -> Result<Option<PreparedAsset>, SessionFailure> {
    let Some(VideoSource {
        part_paths,
        original_name,
        mime_type,
        expected_sha256,
    }) = load_video_source(pool, session_id).await?
    else {
        return Ok(None);
    };
    let asset_id = create_id();
    let storage_key = format!("video/{asset_id}/playback.mp4");
    let final_path = CONFIG.data_dir.join("contents").join(&storage_key);
    let asset_dir = final_path.parent().context("video asset parent")?;
    let source_path = asset_dir.join(".upload-source");
    let result = async {
        update_processing(pool, session_id, "動画を保存中", 5).await;
        fs::create_dir_all(asset_dir).await?;
        let (source_sha256, source_size) =
            copy_files_hashed(part_paths, source_path.clone()).await?;
        if source_sha256 != expected_sha256 {
            return Err(anyhow!("Video SHA-256 mismatch").into());
        }

        update_processing(pool, session_id, "動画を解析中", 10).await;
        let probe = probe_video(&source_path).await?;
        if !video_container_matches(&mime_type, &probe.format.name) {
            return Err(SessionFailure::new(
                "video_container_mismatch",
                "動画のMIME typeと実際のコンテナ形式が一致しません",
            ));
        }
        let copy_video = probe
            .video()
            .context("Uploaded file has no video stream")?
            .compatible_video();
        let copy_audio = probe.audio().is_none_or(|audio| audio.compatible_audio());
        let (sha256, byte_size) = if mime_type == "video/mp4"
            && copy_video
            && copy_audio
            && probe.can_keep_mp4()
            && has_front_index(&source_path).await?
        {
            fs::rename(&source_path, &final_path).await?;
            (source_sha256, source_size)
        } else {
            // The input is already on disk. Estimate the extra space only for
            // files that need conversion. Encoded output size can vary.
            check_disk_space(0, source_size + source_size / 20).await?;
            convert_video(
                pool,
                session_id,
                &source_path,
                &final_path,
                copy_video,
                copy_audio,
                probe.format.duration(),
            )
            .await?;
            let (sha256, byte_size) = (
                hash_file(final_path.clone()).await?,
                fs::metadata(&final_path).await?.len(),
            );
            fs::remove_file(&source_path).await?;
            (sha256, byte_size)
        };
        update_processing(pool, session_id, "DBへ反映中", 90).await;
        Ok(Some(PreparedAsset {
            id: asset_id,
            kind: "video",
            original_name,
            mime_type: "video/mp4".into(),
            byte_size: byte_size as i64,
            sha256,
            storage_key: storage_key.clone(),
            path: final_path.clone(),
        }))
    }
    .await;
    if result.is_err() {
        remove_storage_key(&storage_key).await;
    }
    result
}

pub(super) async fn process_video_session(
    pool: &Pool<Postgres>,
    session_id: &str,
) -> Result<(), SessionFailure> {
    let prepared_video = prepare_video_asset(pool, session_id).await?;
    let prepared_thumbnail = match prepare_video_thumbnail(pool, session_id).await {
        Ok(thumbnail) => thumbnail,
        Err(error) => {
            if let Some(asset) = &prepared_video {
                remove_storage_key(&asset.storage_key).await;
            }
            return Err(error.into());
        }
    };
    let created_storage_keys = prepared_video
        .iter()
        .map(|asset| asset.storage_key.clone())
        .chain(
            prepared_thumbnail
                .iter()
                .map(|asset| asset.storage_key.clone()),
        )
        .collect::<Vec<_>>();

    let result: Result<()> = async {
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
        if operation == "create" && (prepared_video.is_none() || prepared_thumbnail.is_none()) {
            bail!("Create video session is missing media");
        }

        let old_rows = sqlx::query(
            "SELECT ma.id, ma.storage_key, ma.kind::text AS kind FROM media_assets ma
             WHERE ma.id = (SELECT thumbnail_id FROM contents WHERE id = $1)
                OR ma.id = (SELECT asset_id FROM content_video_table WHERE content_id = $1)",
        )
        .bind(&content_id)
        .fetch_all(pool)
        .await?;
        let old_assets = old_rows
            .into_iter()
            .map(|row| {
                (
                    row.get::<String, _>("id"),
                    row.get::<String, _>("storage_key"),
                    row.get::<String, _>("kind"),
                )
            })
            .collect::<Vec<_>>();

        let mut tx = pool.begin().await?;
        if let Some(asset) = &prepared_video {
            insert_asset(&mut tx, asset).await?;
        }
        if let Some(asset) = &prepared_thumbnail {
            insert_asset(&mut tx, asset).await?;
        }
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
        if let Some(asset) = &prepared_video {
            sqlx::query(
                "INSERT INTO content_video_table (content_id, asset_id)
                 VALUES ($1, $2)
                 ON CONFLICT (content_id) DO UPDATE
                 SET asset_id = EXCLUDED.asset_id",
            )
            .bind(&content_id)
            .bind(&asset.id)
            .execute(&mut *tx)
            .await?;
        }
        if let Some(asset) = &prepared_thumbnail {
            sqlx::query("UPDATE contents SET thumbnail_id = $2 WHERE id = $1")
                .bind(&content_id)
                .bind(&asset.id)
                .execute(&mut *tx)
                .await?;
        }
        let removed = old_assets
            .iter()
            .filter(|(_, _, kind)| {
                (kind == "video" && prepared_video.is_some())
                    || (kind == "thumbnail" && prepared_thumbnail.is_some())
            })
            .map(|(id, _, _)| id.clone())
            .collect::<Vec<_>>();
        if !removed.is_empty() {
            sqlx::query("DELETE FROM media_assets WHERE id = ANY($1)")
                .bind(&removed)
                .execute(&mut *tx)
                .await?;
        }
        complete_session(&mut tx, session_id).await?;
        tx.commit().await?;

        for (_, storage_key, kind) in old_assets {
            if (kind == "video" && prepared_video.is_some())
                || (kind == "thumbnail" && prepared_thumbnail.is_some())
            {
                trash_storage_key(&storage_key).await;
            }
        }
        Ok(())
    }
    .await;

    if let Err(error) = result {
        for storage_key in created_storage_keys {
            remove_storage_key(&storage_key).await;
        }
        return Err(error.into());
    }
    Ok(())
}
