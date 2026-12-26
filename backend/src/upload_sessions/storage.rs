use crate::config::CONFIG;
use anyhow::Result;
use cuid2::create_id;
use log::error;
use sqlx::{Pool, Postgres};
use std::{
    collections::HashSet,
    io,
    path::PathBuf,
    time::{Duration, SystemTime},
};
use tokio::fs;

pub(super) fn session_root() -> PathBuf {
    CONFIG
        .tmp_dir
        .clone()
        .unwrap_or_else(|| CONFIG.data_dir.join("tmp"))
        .join("upload_sessions")
}

pub(super) fn session_part_path(session_id: &str, part_id: &str) -> PathBuf {
    session_root().join(session_id).join(part_id)
}

pub(super) fn processing_media_bytes(media_type: &str, input_bytes: u64) -> u64 {
    // Allow for generated WebP files. Space for MP4 conversion is checked
    // after probing, since an already-compatible MP4 is stored as-is.
    const GENERATED_FILE_ALLOWANCE: u64 = 16 * 1024 * 1024;
    if media_type == "image" || input_bytes > 0 {
        input_bytes + GENERATED_FILE_ALLOWANCE
    } else {
        0
    }
}

fn require_space(area: &str, free: u64, needed: u64) -> io::Result<()> {
    if needed <= free {
        return Ok(());
    }
    const MIB: u64 = 1024 * 1024;
    Err(io::Error::new(
        io::ErrorKind::StorageFull,
        format!(
            "サーバーの{area}の空き容量が不足しています（必要 {} MiB、空き {} MiB）。空き容量を確保してください。",
            needed.div_ceil(MIB),
            free / MIB,
        ),
    ))
}

pub(super) async fn check_disk_space(temporary: u64, media: u64) -> io::Result<()> {
    if temporary == 0 && media == 0 {
        return Ok(());
    }
    tokio::task::spawn_blocking(move || {
        let temporary_fs = rustix::fs::statvfs(session_root())?;
        let available = |fs: &rustix::fs::StatVfs| fs.f_bavail.saturating_mul(fs.f_frsize);
        if media == 0 {
            return require_space("一時領域", available(&temporary_fs), temporary);
        }
        let media_fs = rustix::fs::statvfs(CONFIG.data_dir.join("contents"))?;
        if temporary_fs.f_fsid == media_fs.f_fsid {
            return require_space(
                "一時領域・保存先",
                available(&temporary_fs).min(available(&media_fs)),
                temporary.saturating_add(media),
            );
        }
        require_space("一時領域", available(&temporary_fs), temporary)?;
        require_space("保存先", available(&media_fs), media)
    })
    .await?
}

pub(super) async fn remove_storage_key(storage_key: &str) {
    let path = CONFIG.data_dir.join("contents").join(storage_key);
    let target = if storage_key.starts_with("video/") || storage_key.starts_with("images/") {
        path.parent().map(PathBuf::from).unwrap_or(path)
    } else {
        path
    };
    let result = if target.is_dir() {
        fs::remove_dir_all(&target).await
    } else {
        fs::remove_file(&target).await
    };
    if let Err(error) = result
        && error.kind() != std::io::ErrorKind::NotFound
    {
        error!(
            "Could not remove media path [{}]: {error}",
            target.display()
        );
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

fn asset_directory_prefix(storage_key: &str) -> Option<&str> {
    // A key in a nested directory still references the top-level asset directory.
    let (end, _) = storage_key.match_indices('/').nth(1)?;
    Some(&storage_key[..=end])
}

pub(super) async fn cleanup_unreferenced_assets(pool: &Pool<Postgres>) -> Result<()> {
    let referenced = sqlx::query_scalar::<_, String>("SELECT storage_key FROM media_assets")
        .fetch_all(pool)
        .await?
        .into_iter()
        .collect::<HashSet<_>>();
    let referenced_directories = referenced
        .iter()
        .filter_map(|key| asset_directory_prefix(key))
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
            if !referenced_directories.contains(storage_prefix.as_str())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asset_directory_lookup_matches_storage_key_prefixes() {
        let keys = [
            "video/clip/playback.mp4",
            "video/clip/extra/track.mp4",
            "images/album-long/original/source.jpg",
            "images/no-trailing-slash",
            "thumbnail/cover.webp",
        ];
        let directories = keys
            .into_iter()
            .filter_map(asset_directory_prefix)
            .collect::<HashSet<_>>();

        for prefix in [
            "video/clip/",
            "video/clip-long/",
            "images/album/",
            "images/album-long/",
            "images/clip/",
            "images/no-trailing-slash/",
        ] {
            assert_eq!(
                directories.contains(prefix),
                keys.iter().any(|key| key.starts_with(prefix)),
                "{prefix}"
            );
        }
    }
}
