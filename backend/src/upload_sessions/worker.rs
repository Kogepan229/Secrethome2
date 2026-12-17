use super::SessionFailure;
use super::image::process_image_session;
use super::repository::{clear_session_inputs, mark_failed};
use super::storage::{
    check_disk_space, cleanup_media_trash, cleanup_unreferenced_assets, processing_media_bytes,
    remove_session_files, session_part_path, session_root,
};
use super::video::{process_video_session, update_processing};
use anyhow::Result;
use log::{error, info};
use sqlx::{Pool, Postgres, Row};
use std::time::Duration;
use tokio::fs;

pub(super) async fn process_session(
    pool: &Pool<Postgres>,
    session_id: &str,
) -> Result<(), SessionFailure> {
    let Some(row) = sqlx::query(
        "UPDATE upload_sessions
         SET state = 'processing', phase = '処理を開始', processing_progress = 1, updated_at = now()
         WHERE id = $1 AND state = 'queued'
         RETURNING media_type::text AS media_type, expected_bytes,
             (SELECT COALESCE(SUM(p.expected_size), 0)::bigint FROM upload_parts p
              WHERE p.session_id = upload_sessions.id AND p.kind = 'video_chunk') AS video_bytes",
    )
    .bind(session_id)
    .fetch_optional(pool)
    .await?
    else {
        return Ok(());
    };
    let media_type: String = row.get("media_type");
    let input_bytes = row.get::<i64, _>("expected_bytes") as u64;
    let video_bytes = row.get::<i64, _>("video_bytes") as u64;
    check_disk_space(
        video_bytes,
        processing_media_bytes(&media_type, input_bytes, video_bytes),
    )
    .await?;
    match media_type.as_str() {
        "video" => {
            let result = process_video_session(pool, session_id).await;
            // A retry can build this file again from the original parts.
            let _ = fs::remove_file(session_part_path(session_id, "assembled-source")).await;
            result
        }
        "image" => {
            update_processing(pool, session_id, "画像を検証中", 10).await;
            process_image_session(pool, session_id)
                .await
                .map_err(Into::into)
        }
        _ => Err(SessionFailure::new(
            "invalid_media_type",
            "Unknown media type",
        )),
    }
}

pub async fn recover_interrupted_sessions(pool: &Pool<Postgres>) -> Result<()> {
    mark_interrupted_sessions(pool).await?;
    clear_finished_session_inputs(pool).await?;
    let upload_root = session_root();
    if upload_root.exists() {
        fs::remove_dir_all(&upload_root).await?;
    }
    fs::create_dir_all(upload_root).await?;
    Ok(())
}

pub(super) async fn mark_interrupted_sessions(pool: &Pool<Postgres>) -> Result<()> {
    sqlx::query(
        "UPDATE upload_sessions
         SET state = 'failed', phase = 'サーバー再起動により中断',
             error_code = 'interrupted', error_message = '最初からアップロードしてください',
             retryable = false, updated_at = now()
         WHERE state IN ('uploading', 'queued', 'processing') OR (state = 'failed' AND retryable = true)",
    )
    .execute(pool)
    .await?;
    Ok(())
}

pub(super) async fn process_next_session(pool: &Pool<Postgres>) -> Result<bool> {
    let session_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM upload_sessions WHERE state = 'queued' ORDER BY updated_at, id LIMIT 1",
    )
    .fetch_optional(pool)
    .await?;
    let Some(session_id) = session_id else {
        return Ok(false);
    };
    let result = process_session(pool, &session_id).await;
    let keep_inputs = match result {
        Ok(()) => false,
        Err(failure) => {
            error!("Upload session failed [{session_id}]: {}", failure.message);
            mark_failed(
                pool,
                &session_id,
                failure.code,
                &failure.message,
                failure.retryable,
            )
            .await?;
            failure.retryable
        }
    };
    if !keep_inputs {
        remove_session_files(&session_id).await;
    }
    Ok(true)
}

pub fn start_upload_session_worker(pool: Pool<Postgres>) {
    let worker_pool = pool.clone();
    tokio::spawn(async move {
        info!("Start upload session processing worker");
        loop {
            match process_next_session(&worker_pool).await {
                Ok(true) => continue,
                Ok(false) => {}
                Err(error) => error!("Upload worker failed: {error}"),
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    });
    tokio::spawn(async move {
        loop {
            if let Err(error) = cleanup_expired_sessions(&pool).await {
                error!("Upload session cleanup failed: {error}");
            }
            tokio::time::sleep(Duration::from_secs(60 * 60)).await;
        }
    });
}

// Also release references from terminal sessions created by an earlier version.
pub(super) async fn clear_finished_session_inputs(pool: &Pool<Postgres>) -> Result<()> {
    let mut tx = pool.begin().await?;
    let ids = sqlx::query_scalar::<_, String>(
        "SELECT id FROM upload_sessions
         WHERE state IN ('completed', 'cancelled') OR (state = 'failed' AND retryable = false)
         FOR UPDATE",
    )
    .fetch_all(&mut *tx)
    .await?;
    for id in ids {
        clear_session_inputs(&mut tx, &id).await?;
    }
    tx.commit().await?;
    Ok(())
}

pub(super) async fn cleanup_expired_sessions(pool: &Pool<Postgres>) -> Result<()> {
    let rows = sqlx::query(
        "UPDATE upload_sessions
         SET state = 'failed', phase = '期限切れ', error_code = 'session_expired',
             error_message = '最初からアップロードしてください', retryable = false, updated_at = now()
         WHERE state = 'uploading' AND expires_at < now()
         RETURNING id",
    )
    .fetch_all(pool)
    .await?;
    for row in rows {
        let session_id: String = row.get("id");
        remove_session_files(&session_id).await;
    }
    let retry_rows = sqlx::query(
        "UPDATE upload_sessions
         SET retryable = false, phase = '再試行期限切れ', updated_at = now()
         WHERE state = 'failed' AND retryable = true AND expires_at < now()
         RETURNING id",
    )
    .fetch_all(pool)
    .await?;
    for row in retry_rows {
        let session_id: String = row.get("id");
        remove_session_files(&session_id).await;
    }
    clear_finished_session_inputs(pool).await?;
    sqlx::query(
        "DELETE FROM upload_sessions
         WHERE state IN ('completed', 'failed', 'cancelled') AND updated_at < now() - interval '7 days'",
    )
    .execute(pool)
    .await?;
    cleanup_unreferenced_assets(pool).await?;
    cleanup_media_trash().await?;
    Ok(())
}
