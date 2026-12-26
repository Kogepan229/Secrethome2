use super::{
    CreateUploadSessionRequest, FileDescriptor, PartSpec, UploadApiError, UploadOperation,
    VIDEO_CHUNK_SIZE,
};
use cuid2::create_id;
use sqlx::{Pool, Postgres, Row};
use std::collections::HashSet;

pub(super) fn validate_hash(hash: &str) -> bool {
    hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
}

pub(super) fn validate_path_id(id: &str) -> Result<(), UploadApiError> {
    if (10..=64).contains(&id.len())
        && id
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
    {
        return Ok(());
    }
    Err(UploadApiError::bad_request(
        "invalid_id",
        "セッションまたはpart IDが不正です",
    ))
}

pub(super) fn validate_part_bytes(
    size: u64,
    expected_size: u64,
    expected_sha256: &str,
    actual_sha256: &str,
) -> Result<(), UploadApiError> {
    if size != expected_size {
        return Err(UploadApiError::bad_request(
            "part_size_mismatch",
            "送信サイズが予定サイズと一致しません",
        ));
    }
    if expected_sha256 != actual_sha256 {
        return Err(UploadApiError::bad_request(
            "part_hash_mismatch",
            "ファイルのSHA-256が一致しません",
        ));
    }
    Ok(())
}

pub(super) fn normalize_description(description: &Option<String>) -> Option<String> {
    description
        .as_ref()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

pub(super) fn validate_file(
    file: &FileDescriptor,
    allowed_mimes: &[&str],
) -> Result<(), UploadApiError> {
    if file.size == 0 {
        return Err(UploadApiError::bad_request(
            "invalid_file_size",
            "ファイルサイズが許容範囲外です",
        ));
    }
    if !allowed_mimes.contains(&file.mime_type.as_str()) {
        return Err(UploadApiError::bad_request(
            "invalid_mime_type",
            format!("対応していないファイル形式です: {}", file.mime_type),
        ));
    }
    if !validate_hash(&file.sha256) {
        return Err(UploadApiError::bad_request(
            "invalid_sha256",
            "SHA-256が不正です",
        ));
    }
    if file.name.trim().is_empty() {
        return Err(UploadApiError::bad_request(
            "invalid_file_name",
            "ファイル名が空です",
        ));
    }
    Ok(())
}

pub(super) fn total_part_bytes(parts: &[PartSpec]) -> Result<i64, UploadApiError> {
    parts
        .iter()
        .try_fold(0_i64, |total, part| {
            total.checked_add(i64::try_from(part.expected_size).ok()?)
        })
        .ok_or_else(|| {
            UploadApiError::bad_request(
                "invalid_upload_size",
                "ファイルサイズの合計が記録可能な範囲を超えています",
            )
        })
}

pub(super) async fn validate_request(
    pool: &Pool<Postgres>,
    request: &CreateUploadSessionRequest,
    media_type: &str,
) -> Result<(), UploadApiError> {
    let room = sqlx::query("SELECT room_type::text AS room_type FROM rooms WHERE id = $1")
        .bind(&request.room_id)
        .fetch_optional(pool)
        .await
        .map_err(UploadApiError::internal)?
        .ok_or_else(|| UploadApiError::not_found("ルームが存在しません"))?;
    let room_type: String = room.get("room_type");
    if room_type != media_type {
        return Err(UploadApiError::bad_request(
            "room_type_mismatch",
            "ルーム種別とメディア種別が一致しません",
        ));
    }

    match request.operation {
        UploadOperation::Create if request.content_id.is_some() => {
            return Err(UploadApiError::bad_request(
                "unexpected_content_id",
                "createではcontentIdを指定できません",
            ));
        }
        UploadOperation::Update => {
            let content_id = request.content_id.as_ref().ok_or_else(|| {
                UploadApiError::bad_request("missing_content_id", "updateにはcontentIdが必要です")
            })?;
            let content =
                sqlx::query("SELECT room_id, status::text AS status FROM contents WHERE id = $1")
                    .bind(content_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(UploadApiError::internal)?
                    .ok_or_else(|| UploadApiError::not_found("コンテンツが存在しません"))?;
            let content_room_id: String = content.get("room_id");
            let status: String = content.get("status");
            if content_room_id != request.room_id || status != "available" {
                return Err(UploadApiError::bad_request(
                    "invalid_update_target",
                    "更新対象がルームに属していないか、更新可能な状態ではありません",
                ));
            }
        }
        _ => {}
    }

    let unique_tags: HashSet<&String> = request.tag_ids.iter().collect();
    if unique_tags.len() != request.tag_ids.len() {
        return Err(UploadApiError::bad_request(
            "duplicate_tag",
            "同じタグが重複しています",
        ));
    }
    if !request.tag_ids.is_empty() {
        let row = sqlx::query(
            "SELECT COUNT(*)::bigint AS count
             FROM tags t
             INNER JOIN tag_groups tg ON tg.id = t.group_id
             WHERE t.id = ANY($1) AND tg.room_id = $2",
        )
        .bind(&request.tag_ids)
        .bind(&request.room_id)
        .fetch_one(pool)
        .await
        .map_err(UploadApiError::internal)?;
        let count: i64 = row.get("count");
        if count as usize != request.tag_ids.len() {
            return Err(UploadApiError::bad_request(
                "invalid_tag",
                "ルームに属していないタグが含まれています",
            ));
        }
    }

    Ok(())
}

pub(super) fn build_video_parts(
    operation: UploadOperation,
    source: &Option<FileDescriptor>,
    thumbnail: &Option<FileDescriptor>,
) -> Result<Vec<PartSpec>, UploadApiError> {
    if operation == UploadOperation::Create && (source.is_none() || thumbnail.is_none()) {
        return Err(UploadApiError::bad_request(
            "missing_video_media",
            "動画とサムネイルを選択してください",
        ));
    }

    let mut parts = Vec::new();
    if let Some(source) = source {
        validate_file(source, &["video/mp4", "video/quicktime", "video/webm"])?;
        let chunk_count = source.size.div_ceil(VIDEO_CHUNK_SIZE);
        let part_sha256 = source.part_sha256.as_ref().ok_or_else(|| {
            UploadApiError::bad_request(
                "missing_part_hashes",
                "動画チャンクのSHA-256一覧が必要です",
            )
        })?;
        if part_sha256.len() != chunk_count as usize
            || !part_sha256.iter().all(|hash| validate_hash(hash))
        {
            return Err(UploadApiError::bad_request(
                "invalid_part_hashes",
                "動画チャンクのSHA-256一覧が不正です",
            ));
        }
        for index in 0..chunk_count {
            let offset = index * VIDEO_CHUNK_SIZE;
            let expected_size = (source.size - offset).min(VIDEO_CHUNK_SIZE);
            parts.push(PartSpec {
                id: create_id(),
                kind: "video_chunk",
                index: index as i32,
                client_id: Some("video".to_string()),
                original_name: Some(source.name.clone()),
                mime_type: source.mime_type.clone(),
                expected_size,
                expected_sha256: part_sha256[index as usize].to_lowercase(),
            });
        }
    }
    if let Some(thumbnail) = thumbnail {
        validate_file(
            thumbnail,
            &["image/jpeg", "image/png", "image/webp", "image/gif"],
        )?;
        parts.push(PartSpec {
            id: create_id(),
            kind: "thumbnail",
            index: 0,
            client_id: Some("thumbnail".to_string()),
            original_name: Some(thumbnail.name.clone()),
            mime_type: thumbnail.mime_type.clone(),
            expected_size: thumbnail.size,
            expected_sha256: thumbnail.sha256.to_lowercase(),
        });
    }
    Ok(parts)
}
