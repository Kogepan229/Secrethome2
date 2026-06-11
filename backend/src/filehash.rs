use anyhow::Result;
use digest_io::IoWrapper;
use sha2::{Digest, Sha256};
use std::path::PathBuf;

pub async fn hash_file(file_path: PathBuf) -> Result<String> {
    let res: Result<String> = tokio::task::spawn_blocking(move || {
        let mut file = std::fs::File::open(file_path)?;
        let mut hasher = IoWrapper(Sha256::new());
        std::io::copy(&mut file, &mut hasher)?;
        Ok(hex::encode(hasher.0.finalize()))
    })
    .await?;
    res
}
