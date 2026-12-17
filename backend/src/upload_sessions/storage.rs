use crate::config::CONFIG;
use anyhow::Result;
use cuid2::create_id;
use log::error;
use sqlx::{Pool, Postgres};
use std::{
    collections::HashSet,
    path::PathBuf,
    time::{Duration, SystemTime},
};
use tokio::fs;

pub(super) fn session_part_path(session_id: &str, part_id: &str) -> PathBuf {
    CONFIG
        .tmp_dir
        .clone()
        .unwrap_or_else(|| CONFIG.data_dir.join("tmp"))
        .join("upload_sessions")
        .join(session_id)
        .join(part_id)
}

pub(super) async fn remove_storage_key(storage_key: &str) {
    let path = CONFIG.data_dir.join("contents").join(storage_key);
    let target = if storage_key.starts_with("video/") || storage_key.starts_with("images/") {
        path.parent().map(PathBuf::from).unwrap_or(path)
    } else {
        path
    };
    if let Err(error) = if target.is_dir() {
        fs::remove_dir_all(&target).await
    } else {
        fs::remove_file(&target).await
    } {
        if error.kind() != std::io::ErrorKind::NotFound {
            error!(
                "Could not remove media path [{}]: {error}",
                target.display()
            );
        }
    }
}

pub(super) async fn trash_storage_key(storage_key: &str) {
    let path = CONFIG.data_dir.join("contents").join(storage_key);
    let source = if storage_key.starts_with("video/") || storage_key.starts_with("images/") {
        path.parent().map(PathBuf::from).unwrap_or(path)
    } else {
        path
    };
    if fs::metadata(&source).await.is_err() {
        return;
    }
    let trash_dir = CONFIG.data_dir.join("contents").join(".trash");
    if let Err(error) = fs::create_dir_all(&trash_dir).await {
        error!("Could not create media trash: {error}");
        return;
    }
    let destination = trash_dir.join(create_id());
    if let Err(error) = fs::rename(&source, &destination).await {
        error!(
            "Could not move media path [{}] to trash: {error}",
            source.display()
        );
    }
}

pub(super) async fn remove_session_files(session_id: &str) {
    let session_dir = session_part_path(session_id, "placeholder")
        .parent()
        .expect("session part path")
        .to_path_buf();
    let _ = fs::remove_dir_all(session_dir).await;
}

pub(super) async fn path_is_older_than(path: &PathBuf, age: Duration) -> bool {
    fs::metadata(path)
        .await
        .ok()
        .and_then(|metadata| metadata.modified().ok())
        .and_then(|modified| SystemTime::now().duration_since(modified).ok())
        .is_some_and(|elapsed| elapsed >= age)
}

pub(super) async fn cleanup_unreferenced_assets(pool: &Pool<Postgres>) -> Result<()> {
    let referenced = sqlx::query_scalar::<_, String>("SELECT storage_key FROM media_assets")
        .fetch_all(pool)
        .await?
        .into_iter()
        .collect::<HashSet<_>>();
    let contents_root = CONFIG.data_dir.join("contents");
    let minimum_age = Duration::from_secs(24 * 60 * 60);

    for prefix in ["video", "images"] {
        let root = contents_root.join(prefix);
        let Ok(mut entries) = fs::read_dir(&root).await else {
            continue;
        };
        while let Some(entry) = entries.next_entry().await? {
            let path = entry.path();
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            let storage_prefix = format!("{prefix}/{name}/");
            if !referenced
                .iter()
                .any(|key| key.starts_with(&storage_prefix))
                && path_is_older_than(&path, minimum_age).await
            {
                trash_storage_key(&format!("{storage_prefix}source")).await;
            }
        }
    }

    let thumbnail_root = contents_root.join("thumbnail");
    if let Ok(mut entries) = fs::read_dir(&thumbnail_root).await {
        while let Some(entry) = entries.next_entry().await? {
            let path = entry.path();
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            let storage_key = format!("thumbnail/{name}");
            if !referenced.contains(&storage_key) && path_is_older_than(&path, minimum_age).await {
                trash_storage_key(&storage_key).await;
            }
        }
    }
    Ok(())
}

pub(super) async fn cleanup_media_trash() -> Result<()> {
    let root = CONFIG.data_dir.join("contents").join(".trash");
    let Ok(mut entries) = fs::read_dir(&root).await else {
        return Ok(());
    };
    let retention = Duration::from_secs(24 * 60 * 60);
    while let Some(entry) = entries.next_entry().await? {
        let path = entry.path();
        if !path_is_older_than(&path, retention).await {
            continue;
        }
        if entry.file_type().await?.is_dir() {
            fs::remove_dir_all(path).await?;
        } else {
            fs::remove_file(path).await?;
        }
    }
    Ok(())
}
