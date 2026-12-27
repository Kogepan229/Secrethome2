use super::repository::{clear_session_inputs, mark_failed};
use super::storage::{check_disk_space, processing_media_bytes, session_part_path};
use super::validation::{
    build_video_parts, normalize_description, total_part_bytes, validate_file, validate_part_bytes,
    validate_path_id, validate_request,
};
use super::{
    ApiErrorBody, CreateUploadSessionRequest, CreateUploadSessionResponse, ImageManifestRequest,
    MediaRequest, PartSpec, SESSION_TTL_HOURS, UploadApiError, UploadOperation, UploadPartResponse,
    UploadSessionListQuery, UploadSessionStatus,
};
use actix_web::{HttpResponse, Responder, delete, post, put, web};
use anyhow::{Context, Result};
use cuid2::create_id;
use futures_util::StreamExt;
use serde_json::{Map, json};
use sha2::{Digest, Sha256};
use sqlx::{Pool, Postgres, Row, Transaction};
use std::collections::{HashMap, HashSet};
use tokio::{
    fs::{self, File},
    io::AsyncWriteExt,
    sync::Notify,
};

#[post("/file-api/upload-sessions")]
pub async fn create_upload_session_handler(
    pool: web::Data<Pool<Postgres>>,
    web::Json(mut request): web::Json<CreateUploadSessionRequest>,
) -> Result<impl Responder, UploadApiError> {
    request.title = request.title.trim().to_string();
    if request.title.is_empty() {
        return Err(UploadApiError::bad_request(
            "invalid_title",
            "タイトルは1文字以上必要です",
        ));
    }
    request.description = normalize_description(&request.description);

    let media_type = match &request.media {
        MediaRequest::Video { .. } => "video",
        MediaRequest::Image { .. } => "image",
    };
    validate_request(pool.as_ref(), &request, media_type).await?;

    let mut parts = Vec::new();
    match &request.media {
        MediaRequest::Video { source, thumbnail } => {
            parts = build_video_parts(request.operation, source, thumbnail)?;
        }
        MediaRequest::Image { manifest } => {
            if manifest.is_empty() {
                return Err(UploadApiError::bad_request(
                    "empty_image_manifest",
                    "画像は1枚以上必要です",
                ));
            }
            let mut client_ids = HashSet::new();
            let mut existing_ids = Vec::new();
            for (index, entry) in manifest.iter().enumerate() {
                match entry {
                    ImageManifestRequest::Existing { asset_id } => {
                        if request.operation == UploadOperation::Create {
                            return Err(UploadApiError::bad_request(
                                "existing_image_on_create",
                                "createでは既存画像を指定できません",
                            ));
                        }
                        existing_ids.push(asset_id.clone());
                    }
                    ImageManifestRequest::Upload { client_id, file } => {
                        validate_file(
                            file,
                            &["image/jpeg", "image/png", "image/webp", "image/gif"],
                        )?;
                        if !client_ids.insert(client_id.clone()) {
                            return Err(UploadApiError::bad_request(
                                "duplicate_client_id",
                                "画像のclientIdが重複しています",
                            ));
                        }
                        parts.push(PartSpec {
                            id: create_id(),
                            kind: "image",
                            index: index as i32,
                            client_id: Some(client_id.clone()),
                            original_name: Some(file.name.clone()),
                            mime_type: file.mime_type.clone(),
                            expected_size: file.size,
                            expected_sha256: file.sha256.to_lowercase(),
                        });
                    }
                }
            }
            let unique_existing: HashSet<&String> = existing_ids.iter().collect();
            if unique_existing.len() != existing_ids.len() {
                return Err(UploadApiError::bad_request(
                    "duplicate_existing_image",
                    "同じ既存画像が重複しています",
                ));
            }
            if !existing_ids.is_empty() {
                let content_id = request
                    .content_id
                    .as_ref()
                    .expect("validated update content id");
                let row = sqlx::query(
                    "SELECT COUNT(*)::bigint AS count FROM content_images_table
                     WHERE content_id = $1 AND asset_id = ANY($2)",
                )
                .bind(content_id)
                .bind(&existing_ids)
                .fetch_one(pool.as_ref())
                .await
                .map_err(UploadApiError::internal)?;
                let count: i64 = row.get("count");
                if count as usize != existing_ids.len() {
                    return Err(UploadApiError::bad_request(
                        "invalid_existing_image",
                        "更新対象に属していない画像が含まれています",
                    ));
                }
            }
        }
    }

    let expected_bytes = total_part_bytes(&parts)?;
    let session_id = create_id();
    let result_content_id = request.content_id.clone().unwrap_or_else(create_id);
    let expected_source_sha256 = match &request.media {
        MediaRequest::Video { source, .. } => {
            source.as_ref().map(|source| source.sha256.to_lowercase())
        }
        MediaRequest::Image { .. } => None,
    };
    let mut tx = pool.begin().await.map_err(UploadApiError::internal)?;
    if request.resume {
        // Serialize lookup and creation for concurrent retries in the same room.
        sqlx::query("SELECT id FROM rooms WHERE id = $1 FOR NO KEY UPDATE")
            .bind(&request.room_id)
            .execute(&mut *tx)
            .await
            .map_err(UploadApiError::internal)?;
        if let Some(session) = find_resumable_session(
            &mut tx,
            &request,
            &parts,
            media_type,
            expected_source_sha256.as_deref(),
        )
        .await?
        {
            tx.commit().await.map_err(UploadApiError::internal)?;
            return Ok(web::Json(session));
        }
    }
    check_disk_space(
        expected_bytes as u64,
        processing_media_bytes(media_type, expected_bytes as u64),
    )
    .await
    .map_err(UploadApiError::storage)?;

    let insert_result = sqlx::query(
        "INSERT INTO upload_sessions
         (id, operation, room_id, target_content_id, result_content_id, media_type, title,
          description, expected_bytes, expected_source_sha256, expires_at)
         VALUES ($1, $2::upload_operation, $3, $4, $5, $6::room_type, $7, $8, $9, $10,
                 now() + make_interval(hours => $11))",
    )
    .bind(&session_id)
    .bind(request.operation.as_str())
    .bind(&request.room_id)
    .bind(&request.content_id)
    .bind(&result_content_id)
    .bind(media_type)
    .bind(&request.title)
    .bind(&request.description)
    .bind(expected_bytes)
    .bind(expected_source_sha256)
    .bind(SESSION_TTL_HOURS)
    .execute(&mut *tx)
    .await;
    if let Err(error) = insert_result {
        if error
            .as_database_error()
            .and_then(|database_error| database_error.constraint())
            == Some("upload_sessions_one_active_update_idx")
        {
            return Err(UploadApiError::conflict(
                "active_update_exists",
                "このコンテンツは既に更新処理中です",
            ));
        }
        return Err(UploadApiError::internal(error));
    }

    for (index, tag_id) in request.tag_ids.iter().enumerate() {
        sqlx::query(
            "INSERT INTO upload_session_tags (session_id, tag_id, \"order\") VALUES ($1, $2, $3)",
        )
        .bind(&session_id)
        .bind(tag_id)
        .bind(index as i32)
        .execute(&mut *tx)
        .await
        .map_err(UploadApiError::internal)?;
    }
    for part in &parts {
        sqlx::query(
            "INSERT INTO upload_parts
             (id, session_id, kind, \"index\", client_id, original_name, mime_type,
              expected_size, expected_sha256)
             VALUES ($1, $2, $3::upload_part_kind, $4, $5, $6, $7, $8, $9)",
        )
        .bind(&part.id)
        .bind(&session_id)
        .bind(part.kind)
        .bind(part.index)
        .bind(&part.client_id)
        .bind(&part.original_name)
        .bind(&part.mime_type)
        .bind(part.expected_size as i64)
        .bind(&part.expected_sha256)
        .execute(&mut *tx)
        .await
        .map_err(UploadApiError::internal)?;
    }
    if let MediaRequest::Image { manifest } = &request.media {
        for (index, entry) in manifest.iter().enumerate() {
            let (existing_asset_id, part_id) = match entry {
                ImageManifestRequest::Existing { asset_id } => (Some(asset_id.clone()), None),
                ImageManifestRequest::Upload { client_id, .. } => {
                    let part = parts
                        .iter()
                        .find(|part| part.client_id.as_ref() == Some(client_id))
                        .context("Could not map image part")
                        .map_err(UploadApiError::internal)?;
                    (None, Some(part.id.clone()))
                }
            };
            sqlx::query(
                "INSERT INTO upload_session_images (session_id, \"index\", existing_asset_id, part_id)
                 VALUES ($1, $2, $3, $4)",
            )
            .bind(&session_id)
            .bind(index as i32)
            .bind(existing_asset_id)
            .bind(part_id)
            .execute(&mut *tx)
            .await
            .map_err(UploadApiError::internal)?;
        }
    }
    tx.commit().await.map_err(UploadApiError::internal)?;

    let expires_at =
        sqlx::query("SELECT expires_at::text AS expires_at FROM upload_sessions WHERE id = $1")
            .bind(&session_id)
            .fetch_one(pool.as_ref())
            .await
            .map_err(UploadApiError::internal)?
            .get::<String, _>("expires_at");
    let response_parts = parts
        .into_iter()
        .map(|part| UploadPartResponse {
            id: part.id,
            kind: part.kind.to_string(),
            index: part.index,
            client_id: part.client_id,
            expected_size: part.expected_size,
            stored: false,
        })
        .collect();
    Ok(web::Json(CreateUploadSessionResponse {
        id: session_id,
        content_id: result_content_id,
        state: "uploading".to_string(),
        expires_at,
        parts: response_parts,
    }))
}

async fn find_resumable_session(
    tx: &mut Transaction<'_, Postgres>,
    request: &CreateUploadSessionRequest,
    parts: &[PartSpec],
    media_type: &str,
    source_sha256: Option<&str>,
) -> Result<Option<CreateUploadSessionResponse>, UploadApiError> {
    // Client IDs change when the form is submitted again. Match the actual
    // upload plan, then return the stored IDs with the current form's client IDs.
    let part_key = |kind: &str, index| format!("{kind}:{index}");
    let parts_by_key: HashMap<_, _> = parts
        .iter()
        .map(|part| (part_key(part.kind, part.index), part))
        .collect();
    let expected_parts: Map<_, _> = parts_by_key
        .iter()
        .map(|(key, part)| {
            (
                key.clone(),
                json!([
                    part.original_name,
                    part.mime_type,
                    part.expected_size,
                    part.expected_sha256
                ]),
            )
        })
        .collect();
    let mut existing_images = Map::new();
    if let MediaRequest::Image { manifest } = &request.media {
        for (index, entry) in manifest.iter().enumerate() {
            if let ImageManifestRequest::Existing { asset_id } = entry {
                existing_images.insert(index.to_string(), json!(asset_id));
            }
        }
    }

    let session = sqlx::query(
        "SELECT s.id, s.result_content_id, s.expires_at::text AS expires_at
         FROM upload_sessions s
         WHERE s.room_id = $1 AND s.operation = $2::upload_operation
           AND s.target_content_id IS NOT DISTINCT FROM $3
           AND s.media_type = $4::room_type AND s.title = $5
           AND s.description IS NOT DISTINCT FROM $6
           AND s.expected_source_sha256 IS NOT DISTINCT FROM $7
           AND s.state = 'uploading' AND s.expires_at > statement_timestamp()
           AND ARRAY(SELECT tag_id FROM upload_session_tags
                     WHERE session_id = s.id ORDER BY \"order\") = $8::text[]
           AND COALESCE((SELECT jsonb_object_agg(p.kind::text || ':' || p.index,
                                   jsonb_build_array(p.original_name, p.mime_type,
                                                     p.expected_size, p.expected_sha256))
                         FROM upload_parts p WHERE p.session_id = s.id), '{}'::jsonb) = $9::text::jsonb
           AND COALESCE((SELECT jsonb_object_agg(i.index, i.existing_asset_id)
                         FROM upload_session_images i
                         WHERE i.session_id = s.id AND i.existing_asset_id IS NOT NULL),
                        '{}'::jsonb) = $10::text::jsonb
         ORDER BY s.created_at DESC, s.id DESC LIMIT 1 FOR NO KEY UPDATE",
    )
    .bind(&request.room_id)
    .bind(request.operation.as_str())
    .bind(&request.content_id)
    .bind(media_type)
    .bind(&request.title)
    .bind(&request.description)
    .bind(source_sha256)
    .bind(&request.tag_ids)
    .bind(serde_json::Value::Object(expected_parts).to_string())
    .bind(serde_json::Value::Object(existing_images).to_string())
    .fetch_optional(&mut **tx)
    .await
    .map_err(UploadApiError::internal)?;
    let Some(session) = session else {
        return Ok(None);
    };
    let session_id: String = session.get("id");
    let rows = sqlx::query(
        "SELECT id, kind::text AS kind, \"index\", stored FROM upload_parts
         WHERE session_id = $1 ORDER BY kind, \"index\"",
    )
    .bind(&session_id)
    .fetch_all(&mut **tx)
    .await
    .map_err(UploadApiError::internal)?;
    let parts = rows
        .into_iter()
        .map(|row| {
            let kind: String = row.get("kind");
            let index: i32 = row.get("index");
            let part = parts_by_key
                .get(&part_key(&kind, index))
                .context("Could not map resumed upload part")
                .map_err(UploadApiError::internal)?;
            Ok(UploadPartResponse {
                id: row.get("id"),
                kind,
                index,
                client_id: part.client_id.clone(),
                expected_size: part.expected_size,
                stored: row.get("stored"),
            })
        })
        .collect::<Result<Vec<_>, UploadApiError>>()?;
    Ok(Some(CreateUploadSessionResponse {
        id: session_id,
        content_id: session.get("result_content_id"),
        state: "uploading".to_string(),
        expires_at: session.get("expires_at"),
        parts,
    }))
}

pub(super) async fn record_stored_part(
    tx: &mut Transaction<'_, Postgres>,
    session_id: &str,
    part_id: &str,
    size: i64,
) -> Result<bool> {
    let changed = sqlx::query(
        "UPDATE upload_parts SET stored = true, uploaded_size = $1
         WHERE id = $2 AND session_id = $3 AND stored = false",
    )
    .bind(size)
    .bind(part_id)
    .bind(session_id)
    .execute(&mut **tx)
    .await?
    .rows_affected();
    if changed == 1 {
        sqlx::query(
            "UPDATE upload_sessions SET uploaded_bytes = uploaded_bytes + $1, updated_at = now()
             WHERE id = $2",
        )
        .bind(size)
        .bind(session_id)
        .execute(&mut **tx)
        .await?;
    }
    Ok(changed == 1)
}

#[put("/file-api/upload-sessions/{session_id}/parts/{part_id}")]
pub async fn upload_session_part_handler(
    pool: web::Data<Pool<Postgres>>,
    path: web::Path<(String, String)>,
    mut payload: web::Payload,
) -> Result<impl Responder, UploadApiError> {
    let (session_id, part_id) = path.into_inner();
    validate_path_id(&session_id)?;
    validate_path_id(&part_id)?;
    let row = sqlx::query(
        "SELECT p.expected_size, p.expected_sha256, p.stored,
                s.state::text AS state, s.expires_at < now() AS expired
         FROM upload_parts p
         INNER JOIN upload_sessions s ON s.id = p.session_id
         WHERE p.id = $1 AND p.session_id = $2",
    )
    .bind(&part_id)
    .bind(&session_id)
    .fetch_optional(pool.as_ref())
    .await
    .map_err(UploadApiError::internal)?
    .ok_or_else(|| UploadApiError::not_found("アップロードpartが存在しません"))?;
    let stored: bool = row.get("stored");
    if stored {
        return Ok(HttpResponse::NoContent().finish());
    }
    let state: String = row.get("state");
    let expired: bool = row.get("expired");
    if state != "uploading" || expired {
        return Err(UploadApiError::conflict(
            "session_not_uploading",
            "セッションはファイルを受け付けていません",
        ));
    }
    let expected_size: i64 = row.get("expected_size");
    let expected_sha256: String = row.get("expected_sha256");
    check_disk_space(expected_size as u64, 0)
        .await
        .map_err(UploadApiError::storage)?;

    let target_path = session_part_path(&session_id, &part_id);
    let parent = target_path
        .parent()
        .context("part path has no parent")
        .map_err(UploadApiError::internal)?;
    fs::create_dir_all(parent)
        .await
        .map_err(UploadApiError::storage)?;
    let temporary_path = parent.join(format!("{}.{}.upload", part_id, create_id()));
    let received: Result<u64, UploadApiError> = async {
        let mut file = File::create(&temporary_path)
            .await
            .map_err(UploadApiError::storage)?;
        let mut size = 0_u64;
        let mut hash = Sha256::new();
        while let Some(chunk) = payload.next().await {
            let chunk = chunk.map_err(UploadApiError::internal)?;
            size += chunk.len() as u64;
            if size > expected_size as u64 {
                return Err(UploadApiError::bad_request(
                    "part_too_large",
                    "送信サイズが予定サイズを超えています",
                ));
            }
            hash.update(&chunk);
            file.write_all(&chunk)
                .await
                .map_err(UploadApiError::storage)?;
        }
        file.flush().await.map_err(UploadApiError::storage)?;
        validate_part_bytes(
            size,
            expected_size as u64,
            &expected_sha256,
            &hex::encode(hash.finalize()),
        )?;
        Ok(size)
    }
    .await;
    let size = match received {
        Ok(size) => size,
        Err(error) => {
            let _ = fs::remove_file(&temporary_path).await;
            return Err(error);
        }
    };
    // Serialize the final publish with cancellation. A request that started before
    // cancellation must not restore the cancelled session's files or part rows.
    let result: Result<(), UploadApiError> = async {
        let mut tx = pool.begin().await.map_err(UploadApiError::internal)?;
        let accepting: Option<bool> = sqlx::query_scalar(
            "SELECT state = 'uploading' AND expires_at > now()
             FROM upload_sessions WHERE id = $1 FOR UPDATE",
        )
        .bind(&session_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(UploadApiError::internal)?;
        if accepting != Some(true) {
            return Err(UploadApiError::conflict(
                "session_not_uploading",
                "セッションはファイルを受け付けていません",
            ));
        }
        fs::rename(&temporary_path, &target_path)
            .await
            .map_err(UploadApiError::storage)?;
        record_stored_part(&mut tx, &session_id, &part_id, size as i64)
            .await
            .map_err(UploadApiError::internal)?;
        tx.commit().await.map_err(UploadApiError::internal)?;
        Ok(())
    }
    .await;
    if result.is_err() {
        let _ = fs::remove_file(&temporary_path).await;
    }
    result?;
    Ok(HttpResponse::NoContent().finish())
}

#[post("/file-api/upload-sessions/{session_id}/finalize")]
pub async fn finalize_upload_session_handler(
    pool: web::Data<Pool<Postgres>>,
    queue_ready: web::Data<Notify>,
    session_id: web::Path<String>,
) -> Result<HttpResponse, UploadApiError> {
    finalize_upload_session(pool.as_ref(), queue_ready.as_ref(), session_id.into_inner()).await
}

pub(super) async fn finalize_upload_session(
    pool: &Pool<Postgres>,
    queue_ready: &Notify,
    session_id: String,
) -> Result<HttpResponse, UploadApiError> {
    validate_path_id(&session_id)?;
    let row = sqlx::query(
        "SELECT state::text AS state, expires_at < now() AS expired,
                (SELECT COUNT(*) FROM upload_parts WHERE session_id = s.id AND stored = false) AS missing
         FROM upload_sessions s WHERE id = $1",
    )
    .bind(&session_id)
    .fetch_optional(pool)
    .await
    .map_err(UploadApiError::internal)?
    .ok_or_else(|| UploadApiError::not_found("セッションが存在しません"))?;
    let state: String = row.get("state");
    if state == "queued" || state == "processing" || state == "completed" {
        return Ok(HttpResponse::Accepted().json(serde_json::json!({
            "id": session_id,
            "state": state
        })));
    }
    if state != "uploading" {
        return Err(UploadApiError::conflict(
            "invalid_session_state",
            "確定できないセッション状態です",
        ));
    }
    if row.get::<bool, _>("expired") {
        mark_failed(
            pool,
            &session_id,
            "session_expired",
            "アップロードセッションの有効期限が切れました",
            false,
        )
        .await
        .map_err(UploadApiError::internal)?;
        return Err(UploadApiError::conflict(
            "session_expired",
            "アップロードセッションの有効期限が切れました",
        ));
    }
    let missing: i64 = row.get("missing");
    if missing > 0 {
        return Err(UploadApiError::conflict(
            "missing_parts",
            format!("未送信のファイルpartが{missing}件あります"),
        ));
    }

    let changed = sqlx::query(
        "UPDATE upload_sessions
         SET state = 'queued', phase = '処理待ち', processing_progress = 0, updated_at = now()
         WHERE id = $1 AND state = 'uploading'",
    )
    .bind(&session_id)
    .execute(pool)
    .await
    .map_err(UploadApiError::internal)?
    .rows_affected();
    if changed != 1 {
        let state: String =
            sqlx::query_scalar("SELECT state::text FROM upload_sessions WHERE id = $1")
                .bind(&session_id)
                .fetch_one(pool)
                .await
                .map_err(UploadApiError::internal)?;
        if matches!(state.as_str(), "queued" | "processing" | "completed") {
            return Ok(HttpResponse::Accepted().json(serde_json::json!({
                "id": session_id,
                "state": state
            })));
        }
        return Err(UploadApiError::conflict(
            "invalid_session_state",
            "確定できないセッション状態です",
        ));
    }
    queue_ready.notify_one();
    Ok(HttpResponse::Accepted().json(serde_json::json!({
        "id": session_id,
        "state": "queued"
    })))
}

pub(super) fn status_from_row(row: sqlx::postgres::PgRow) -> UploadSessionStatus {
    let expected_bytes: i64 = row.get("expected_bytes");
    let uploaded_bytes: i64 = row.get("uploaded_bytes");
    let processing_progress: i32 = row.get("processing_progress");
    let state: String = row.get("state");
    let progress = match state.as_str() {
        "processing" => processing_progress,
        "completed" => 100,
        _ if expected_bytes > 0 => {
            (i128::from(uploaded_bytes) * 100 / i128::from(expected_bytes)).min(100) as i32
        }
        _ => 0,
    };
    let error_code: Option<String> = row.get("error_code");
    let error_message: Option<String> = row.get("error_message");
    UploadSessionStatus {
        id: row.get("id"),
        operation: row.get("operation"),
        room_id: row.get("room_id"),
        content_id: row.get("result_content_id"),
        media_type: row.get("media_type"),
        title: row.get("title"),
        state,
        phase: row.get("phase"),
        progress: progress.clamp(0, 100),
        error: error_code.map(|code| ApiErrorBody {
            code,
            message: error_message.unwrap_or_else(|| "処理に失敗しました".to_string()),
        }),
        retryable: row.get("retryable"),
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
    }
}

#[actix_web::get("/file-api/upload-sessions/{session_id}")]
pub async fn get_upload_session_handler(
    pool: web::Data<Pool<Postgres>>,
    session_id: web::Path<String>,
) -> Result<impl Responder, UploadApiError> {
    validate_path_id(session_id.as_str())?;
    let row = sqlx::query(
        "SELECT id, operation::text AS operation, room_id, result_content_id,
                media_type::text AS media_type, title, state::text AS state, phase,
                expected_bytes, uploaded_bytes, processing_progress, error_code, error_message,
                retryable, created_at::text AS created_at, updated_at::text AS updated_at
         FROM upload_sessions WHERE id = $1",
    )
    .bind(session_id.into_inner())
    .fetch_optional(pool.as_ref())
    .await
    .map_err(UploadApiError::internal)?
    .ok_or_else(|| UploadApiError::not_found("セッションが存在しません"))?;
    Ok(web::Json(status_from_row(row)))
}

#[actix_web::get("/file-api/upload-sessions")]
pub async fn list_upload_sessions_handler(
    pool: web::Data<Pool<Postgres>>,
    web::Query(query_params): web::Query<UploadSessionListQuery>,
) -> Result<impl Responder, UploadApiError> {
    let rows = sqlx::query(
        "SELECT id, operation::text AS operation, room_id, result_content_id,
                media_type::text AS media_type, title, state::text AS state, phase,
                expected_bytes, uploaded_bytes, processing_progress, error_code, error_message,
                retryable, created_at::text AS created_at, updated_at::text AS updated_at
         FROM upload_sessions WHERE room_id = $1 ORDER BY created_at DESC LIMIT $2",
    )
    .bind(query_params.room_id)
    .bind(query_params.limit.unwrap_or(20).clamp(1, 20))
    .fetch_all(pool.as_ref())
    .await
    .map_err(UploadApiError::internal)?;
    Ok(web::Json(
        rows.into_iter().map(status_from_row).collect::<Vec<_>>(),
    ))
}

#[post("/file-api/upload-sessions/{session_id}/retry")]
pub async fn retry_upload_session_handler(
    pool: web::Data<Pool<Postgres>>,
    queue_ready: web::Data<Notify>,
    session_id: web::Path<String>,
) -> Result<impl Responder, UploadApiError> {
    let session_id = session_id.into_inner();
    validate_path_id(&session_id)?;
    let session_dir = session_part_path(&session_id, "placeholder")
        .parent()
        .expect("session part path")
        .to_path_buf();
    if fs::metadata(&session_dir).await.is_err()
        && sqlx::query_scalar::<_, bool>(
            "SELECT expected_bytes > 0 FROM upload_sessions WHERE id = $1",
        )
        .bind(&session_id)
        .fetch_optional(pool.as_ref())
        .await
        .map_err(UploadApiError::internal)?
            == Some(true)
    {
        return Err(UploadApiError::conflict(
            "retry_source_missing",
            "再試行に必要な一時ファイルがありません。最初からアップロードしてください",
        ));
    }
    let changed = sqlx::query(
        "UPDATE upload_sessions SET state = 'queued', phase = '再処理待ち', error_code = NULL,
                error_message = NULL, retryable = false, processing_progress = 0, updated_at = now()
         WHERE id = $1 AND state = 'failed' AND retryable = true AND expires_at > now()",
    )
    .bind(&session_id)
    .execute(pool.as_ref())
    .await
    .map_err(UploadApiError::internal)?
    .rows_affected();
    if changed != 1 {
        return Err(UploadApiError::conflict(
            "session_not_retryable",
            "このセッションは再試行できません",
        ));
    }
    queue_ready.notify_one();
    Ok(HttpResponse::Accepted().json(serde_json::json!({
        "id": session_id,
        "state": "queued"
    })))
}

#[delete("/file-api/upload-sessions/{session_id}")]
pub async fn cancel_upload_session_handler(
    pool: web::Data<Pool<Postgres>>,
    session_id: web::Path<String>,
) -> Result<impl Responder, UploadApiError> {
    let session_id = session_id.into_inner();
    validate_path_id(&session_id)?;
    cancel_upload_session(pool.as_ref(), &session_id).await?;
    let session_dir = session_part_path(&session_id, "placeholder")
        .parent()
        .expect("session part path")
        .to_path_buf();
    let _ = fs::remove_dir_all(session_dir).await;
    Ok(HttpResponse::NoContent().finish())
}

pub(super) async fn cancel_upload_session(
    pool: &Pool<Postgres>,
    session_id: &str,
) -> Result<(), UploadApiError> {
    let mut tx = pool.begin().await.map_err(UploadApiError::internal)?;
    let state: Option<String> =
        sqlx::query_scalar("SELECT state::text FROM upload_sessions WHERE id = $1 FOR UPDATE")
            .bind(session_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(UploadApiError::internal)?;
    match state.as_deref() {
        Some("uploading" | "queued" | "failed" | "cancelled") => {}
        _ => {
            return Err(UploadApiError::conflict(
                "session_not_cancellable",
                "このセッションはキャンセルできません",
            ));
        }
    }
    sqlx::query(
        "UPDATE upload_sessions SET state = 'cancelled', phase = 'キャンセル済み',
                error_code = NULL, error_message = NULL, retryable = false, updated_at = now()
         WHERE id = $1",
    )
    .bind(session_id)
    .execute(&mut *tx)
    .await
    .map_err(UploadApiError::internal)?;
    clear_session_inputs(&mut tx, session_id)
        .await
        .map_err(UploadApiError::internal)?;
    tx.commit().await.map_err(UploadApiError::internal)?;
    Ok(())
}
