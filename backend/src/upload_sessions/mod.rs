use actix_web::{HttpResponse, ResponseError, http::StatusCode};
use log::error;
use serde::{Deserialize, Serialize};
use std::{fmt::Display, path::PathBuf};

mod api;
mod image;
mod repository;
mod storage;
#[cfg(test)]
mod tests;
mod validation;
mod video;
mod video_mp4;
mod worker;

pub use api::{
    cancel_upload_session_handler, create_upload_session_handler, finalize_upload_session_handler,
    get_upload_session_handler, list_upload_sessions_handler, retry_upload_session_handler,
    upload_session_part_handler,
};
pub use worker::{recover_interrupted_sessions, start_upload_session_worker};

const VIDEO_CHUNK_SIZE: u64 = 8 * 1024 * 1024;
const SESSION_TTL_HOURS: i32 = 24;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ApiErrorBody {
    code: String,
    message: String,
}

#[derive(Debug)]
pub struct UploadApiError {
    status: StatusCode,
    code: String,
    message: String,
}

impl UploadApiError {
    fn bad_request(code: &str, message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            code: code.to_string(),
            message: message.into(),
        }
    }

    fn not_found(message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::NOT_FOUND,
            code: "not_found".to_string(),
            message: message.into(),
        }
    }

    fn conflict(code: &str, message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::CONFLICT,
            code: code.to_string(),
            message: message.into(),
        }
    }

    fn internal(error: impl Display) -> Self {
        error!("Upload session API error: {error}");
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            code: "internal_error".to_string(),
            message: "不明なエラーが発生しました".to_string(),
        }
    }

    fn storage(error: std::io::Error) -> Self {
        if error.kind() != std::io::ErrorKind::StorageFull {
            return Self::internal(error);
        }
        Self {
            status: StatusCode::INSUFFICIENT_STORAGE,
            code: "insufficient_storage".to_string(),
            message: storage_error_message(&error),
        }
    }
}

fn storage_error_message(error: &std::io::Error) -> String {
    if error.raw_os_error().is_some() {
        return "サーバーの空き容量が不足しています。空き容量を確保してください。".to_string();
    }
    error.to_string()
}

impl Display for UploadApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.message.fmt(f)
    }
}

impl ResponseError for UploadApiError {
    fn status_code(&self) -> StatusCode {
        self.status
    }

    fn error_response(&self) -> HttpResponse {
        HttpResponse::build(self.status).json(ApiErrorBody {
            code: self.code.clone(),
            message: self.message.clone(),
        })
    }
}

#[derive(Debug, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum UploadOperation {
    Create,
    Update,
}

impl UploadOperation {
    fn as_str(self) -> &'static str {
        match self {
            Self::Create => "create",
            Self::Update => "update",
        }
    }
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct FileDescriptor {
    name: String,
    mime_type: String,
    size: u64,
    sha256: String,
    part_sha256: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum MediaRequest {
    Video {
        source: Option<FileDescriptor>,
        thumbnail: Option<FileDescriptor>,
    },
    Image {
        manifest: Vec<ImageManifestRequest>,
    },
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
enum ImageManifestRequest {
    Existing {
        asset_id: String,
    },
    Upload {
        client_id: String,
        file: FileDescriptor,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateUploadSessionRequest {
    #[serde(default)]
    resume: bool,
    operation: UploadOperation,
    room_id: String,
    content_id: Option<String>,
    title: String,
    description: Option<String>,
    tag_ids: Vec<String>,
    media: MediaRequest,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UploadPartResponse {
    id: String,
    kind: String,
    index: i32,
    client_id: Option<String>,
    expected_size: u64,
    stored: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateUploadSessionResponse {
    id: String,
    content_id: String,
    state: String,
    expires_at: String,
    parts: Vec<UploadPartResponse>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadSessionStatus {
    id: String,
    operation: String,
    room_id: String,
    content_id: String,
    media_type: String,
    title: String,
    state: String,
    phase: String,
    progress: i32,
    error: Option<ApiErrorBody>,
    retryable: bool,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadSessionListQuery {
    room_id: String,
    limit: Option<i64>,
}

#[derive(Debug)]
struct PartSpec {
    id: String,
    kind: &'static str,
    index: i32,
    client_id: Option<String>,
    original_name: Option<String>,
    mime_type: String,
    expected_size: u64,
    expected_sha256: String,
}

#[derive(Debug)]
struct SessionFailure {
    code: &'static str,
    message: String,
    retryable: bool,
}

impl SessionFailure {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            retryable: false,
        }
    }

    fn retryable(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            retryable: true,
        }
    }
}

impl From<anyhow::Error> for SessionFailure {
    fn from(value: anyhow::Error) -> Self {
        if let Some(error) = value.downcast_ref::<std::io::Error>()
            && error.kind() == std::io::ErrorKind::StorageFull
        {
            return Self::retryable("insufficient_storage", storage_error_message(error));
        }
        Self::new("processing_failed", value.to_string())
    }
}

impl From<std::io::Error> for SessionFailure {
    fn from(value: std::io::Error) -> Self {
        if value.kind() == std::io::ErrorKind::StorageFull {
            return Self::retryable("insufficient_storage", storage_error_message(&value));
        }
        Self::new("io_error", value.to_string())
    }
}

impl From<sqlx::Error> for SessionFailure {
    fn from(value: sqlx::Error) -> Self {
        Self::new("database_error", value.to_string())
    }
}

#[derive(Debug)]
struct PreparedAsset {
    id: String,
    kind: &'static str,
    original_name: String,
    mime_type: String,
    byte_size: i64,
    sha256: String,
    storage_key: String,
    path: PathBuf,
}
