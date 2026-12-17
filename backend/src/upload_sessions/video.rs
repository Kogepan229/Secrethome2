use super::image::prepare_video_thumbnail;
use super::repository::{apply_content_and_tags, complete_session, insert_asset};
use super::storage::{remove_storage_key, session_part_path, trash_storage_key};
use super::{PreparedAsset, SessionFailure};
use crate::{config::CONFIG, filehash::hash_file};
use anyhow::{Context, Result, bail};
use cuid2::create_id;
use sqlx::{Pool, Postgres, Row};
use std::{path::PathBuf, process::Stdio};
use tokio::{
    fs::{self, File},
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader as AsyncBufReader},
};

pub(super) async fn combine_video_parts(
    pool: &Pool<Postgres>,
    session_id: &str,
) -> Result<Option<(PathBuf, String, String, i64, String)>> {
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
    if rows.is_empty() {
        return Ok(None);
    }
    let original_name: String = rows[0].get("original_name");
    let mime_type: String = rows[0].get("mime_type");
    let expected_sha256: String = rows[0]
        .get::<Option<String>, _>("expected_source_sha256")
        .context("Missing video SHA-256")?;
    let output_path = session_part_path(session_id, "assembled-source");
    let mut output = File::create(&output_path).await?;
    for row in rows {
        let part_id: String = row.get("id");
        let mut input = File::open(session_part_path(session_id, &part_id)).await?;
        tokio::io::copy(&mut input, &mut output).await?;
    }
    output.flush().await?;
    drop(output);
    let actual_sha256 = hash_file(output_path.clone()).await?;
    if actual_sha256 != expected_sha256 {
        bail!("Video SHA-256 mismatch");
    }
    let size = fs::metadata(&output_path).await?.len() as i64;
    Ok(Some((
        output_path,
        original_name,
        mime_type,
        size,
        actual_sha256,
    )))
}

pub(super) async fn probe_video(
    source: &PathBuf,
) -> Result<(String, Option<String>, String, Option<f64>)> {
    let output = tokio::process::Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type,codec_name:format=format_name,duration",
            "-of",
            "json",
        ])
        .arg(source)
        .output()
        .await?;
    if !output.status.success() {
        bail!("ffprobe could not read the uploaded video");
    }
    let value: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    let streams = value["streams"]
        .as_array()
        .context("Missing ffprobe streams")?;
    let video_codec = streams
        .iter()
        .find(|stream| stream["codec_type"] == "video")
        .and_then(|stream| stream["codec_name"].as_str())
        .context("Uploaded file has no video stream")?
        .to_string();
    let audio_codec = streams
        .iter()
        .find(|stream| stream["codec_type"] == "audio")
        .and_then(|stream| stream["codec_name"].as_str())
        .map(str::to_string);
    let format_name = value["format"]["format_name"]
        .as_str()
        .context("Missing ffprobe container format")?
        .to_string();
    let duration = value["format"]["duration"]
        .as_str()
        .and_then(|duration| duration.parse::<f64>().ok())
        .filter(|duration| duration.is_finite() && *duration > 0.0);
    Ok((video_codec, audio_codec, format_name, duration))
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

pub(super) fn video_extension(mime_type: &str) -> Result<&'static str> {
    match mime_type {
        "video/mp4" => Ok("mp4"),
        "video/quicktime" => Ok("mov"),
        "video/webm" => Ok("webm"),
        _ => bail!("Unsupported video MIME"),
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

pub(super) async fn prepare_video_asset(
    pool: &Pool<Postgres>,
    session_id: &str,
) -> Result<Option<(PreparedAsset, &'static str)>, SessionFailure> {
    let Some((source, original_name, mime_type, byte_size, sha256)) =
        combine_video_parts(pool, session_id).await?
    else {
        return Ok(None);
    };
    update_processing(pool, session_id, "動画を解析中", 10).await;
    let (video_codec, audio_codec, format_name, duration) = probe_video(&source).await?;
    if !video_container_matches(&mime_type, &format_name) {
        return Err(SessionFailure::new(
            "video_container_mismatch",
            "動画のMIME typeと実際のコンテナ形式が一致しません",
        ));
    }
    let hls_compatible = video_codec == "h264"
        && audio_codec
            .as_ref()
            .is_none_or(|audio_codec| audio_codec == "aac");
    let asset_id = create_id();
    let extension = video_extension(&mime_type)?;
    let storage_key = format!("video/{asset_id}/source.{extension}");
    let final_path = CONFIG.data_dir.join("contents").join(&storage_key);
    let result: Result<Option<(PreparedAsset, &'static str)>, SessionFailure> = async {
        fs::create_dir_all(final_path.parent().context("video asset parent")?).await?;
        fs::copy(&source, &final_path).await?;
        if hash_file(final_path.clone()).await? != sha256 {
            return Err(SessionFailure::new(
                "stored_video_hash_mismatch",
                "保存した元動画のSHA-256が一致しません",
            ));
        }

        let playback_mode = if hls_compatible {
            update_processing(pool, session_id, "無劣化HLSを生成中", 35).await;
            let hls_dir = final_path
                .parent()
                .context("video asset directory")?
                .join("hls");
            fs::create_dir_all(&hls_dir).await?;
            let playlist = hls_dir.join("playlist.m3u8");
            let mut child = tokio::process::Command::new("ffmpeg")
                .args(["-y", "-loglevel", "error", "-i"])
                .arg(&final_path)
                .args([
                    "-map",
                    "0:v:0",
                    "-map",
                    "0:a:0?",
                    "-c",
                    "copy",
                    "-f",
                    "hls",
                    "-hls_time",
                    "5",
                    "-hls_playlist_type",
                    "vod",
                    "-hls_segment_type",
                    "fmp4",
                    "-hls_fmp4_init_filename",
                    "init.mp4",
                    "-progress",
                    "pipe:1",
                    "-nostats",
                ])
                .arg(&playlist)
                .kill_on_drop(true)
                .stdout(Stdio::piped())
                .spawn()
                .map_err(|error| SessionFailure::retryable("ffmpeg_failed", error.to_string()))?;
            if let Some(stdout) = child.stdout.take() {
                let mut lines = AsyncBufReader::new(stdout).lines();
                let mut last_progress = 35;
                while let Some(line) = lines.next_line().await.map_err(|error| {
                    SessionFailure::retryable("ffmpeg_failed", error.to_string())
                })? {
                    let Some(value) = line.strip_prefix("out_time_us=") else {
                        continue;
                    };
                    let Some(microseconds) = value.parse::<f64>().ok() else {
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
                        update_processing(pool, session_id, "無劣化HLSを生成中", progress).await;
                    }
                }
            }
            let status = child
                .wait()
                .await
                .map_err(|error| SessionFailure::retryable("ffmpeg_failed", error.to_string()))?;
            if !status.success() {
                return Err(SessionFailure::retryable(
                    "ffmpeg_failed",
                    format!("FFmpeg exited with status {:?}", status.code()),
                ));
            }
            "hls"
        } else {
            "direct"
        };
        update_processing(pool, session_id, "DBへ反映中", 90).await;
        Ok(Some((
            PreparedAsset {
                id: asset_id,
                kind: "video",
                original_name,
                mime_type,
                byte_size,
                sha256,
                storage_key: storage_key.clone(),
                path: final_path.clone(),
            },
            playback_mode,
        )))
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
            if let Some((asset, _)) = &prepared_video {
                remove_storage_key(&asset.storage_key).await;
            }
            return Err(error.into());
        }
    };
    let created_storage_keys = prepared_video
        .iter()
        .map(|(asset, _)| asset.storage_key.clone())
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
        if let Some((asset, _)) = &prepared_video {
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
        if let Some((asset, playback_mode)) = &prepared_video {
            sqlx::query(
                "INSERT INTO content_video_table (content_id, asset_id, playback_mode)
                 VALUES ($1, $2, $3::video_playback_mode)
                 ON CONFLICT (content_id) DO UPDATE
                 SET asset_id = EXCLUDED.asset_id, playback_mode = EXCLUDED.playback_mode",
            )
            .bind(&content_id)
            .bind(&asset.id)
            .bind(playback_mode)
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
