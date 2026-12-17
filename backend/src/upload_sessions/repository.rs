use super::PreparedAsset;
use anyhow::{Result, bail};
use sqlx::{Pool, Postgres, Transaction};

pub(super) async fn clear_session_inputs(
    tx: &mut Transaction<'_, Postgres>,
    session_id: &str,
) -> Result<()> {
    // Keep the status summary, but release references to editable images and tags.
    for query in [
        "DELETE FROM upload_session_images WHERE session_id = $1",
        "DELETE FROM upload_session_tags WHERE session_id = $1",
        "DELETE FROM upload_parts WHERE session_id = $1",
    ] {
        sqlx::query(query)
            .bind(session_id)
            .execute(&mut **tx)
            .await?;
    }
    Ok(())
}

pub(super) async fn complete_session(
    tx: &mut Transaction<'_, Postgres>,
    session_id: &str,
) -> Result<()> {
    clear_session_inputs(tx, session_id).await?;
    sqlx::query(
        "UPDATE upload_sessions SET state = 'completed', phase = '完了',
                processing_progress = 100, retryable = false, updated_at = now()
         WHERE id = $1",
    )
    .bind(session_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub(super) async fn mark_failed(
    pool: &Pool<Postgres>,
    session_id: &str,
    code: &str,
    message: &str,
    retryable: bool,
) -> Result<()> {
    let mut tx = pool.begin().await?;
    let changed = sqlx::query(
        "UPDATE upload_sessions
         SET state = 'failed', phase = '処理に失敗', error_code = $2, error_message = $3,
             retryable = $4, updated_at = now()
         WHERE id = $1 AND state NOT IN ('completed', 'cancelled')",
    )
    .bind(session_id)
    .bind(code)
    .bind(message)
    .bind(retryable)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if changed == 1 && !retryable {
        clear_session_inputs(&mut tx, session_id).await?;
    }
    tx.commit().await?;
    Ok(())
}

pub(super) async fn insert_asset(
    tx: &mut Transaction<'_, Postgres>,
    asset: &PreparedAsset,
) -> Result<()> {
    sqlx::query(
        "INSERT INTO media_assets
         (id, kind, original_name, mime_type, byte_size, sha256, storage_key)
         VALUES ($1, $2::media_kind, $3, $4, $5, $6, $7)",
    )
    .bind(&asset.id)
    .bind(asset.kind)
    .bind(&asset.original_name)
    .bind(&asset.mime_type)
    .bind(asset.byte_size)
    .bind(&asset.sha256)
    .bind(&asset.storage_key)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub(super) async fn apply_content_and_tags(
    tx: &mut Transaction<'_, Postgres>,
    session_id: &str,
    operation: &str,
    result_content_id: &str,
    room_id: &str,
    title: &str,
    description: &Option<String>,
) -> Result<()> {
    if operation == "create" {
        sqlx::query(
            "INSERT INTO contents (id, room_id, title, description, status)
             VALUES ($1, $2, $3, $4, 'available')",
        )
        .bind(result_content_id)
        .bind(room_id)
        .bind(title)
        .bind(description)
        .execute(&mut **tx)
        .await?;
    } else {
        let changed = sqlx::query(
            "UPDATE contents SET title = $2, description = $3, updated_at = now()
             WHERE id = $1 AND room_id = $4 AND status = 'available'",
        )
        .bind(result_content_id)
        .bind(title)
        .bind(description)
        .bind(room_id)
        .execute(&mut **tx)
        .await?
        .rows_affected();
        if changed != 1 {
            bail!("Update target changed while processing");
        }
    }
    sqlx::query("DELETE FROM content_tags_table WHERE content_id = $1")
        .bind(result_content_id)
        .execute(&mut **tx)
        .await?;
    sqlx::query(
        "INSERT INTO content_tags_table (content_id, tag_id, \"order\")
         SELECT $2, tag_id, \"order\" FROM upload_session_tags WHERE session_id = $1
         ORDER BY \"order\"",
    )
    .bind(session_id)
    .bind(result_content_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}
