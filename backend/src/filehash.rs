use anyhow::Result;
use digest_io::IoWrapper;
use sha2::{Digest, Sha256};
use std::{
    io::{ErrorKind, Read, Write},
    path::PathBuf,
};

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

/// Writes `sources` one after another into a new file at `destination` and
/// returns the SHA-256 and size of the written bytes, reading every source once.
pub async fn copy_files_hashed(
    sources: Vec<PathBuf>,
    destination: PathBuf,
) -> Result<(String, u64)> {
    tokio::task::spawn_blocking(move || {
        let mut output = std::fs::File::create(destination)?;
        let mut hasher = Sha256::new();
        let mut buffer = vec![0; 1024 * 1024];
        let mut size = 0;
        for source in sources {
            let mut input = std::fs::File::open(source)?;
            loop {
                let read = match input.read(&mut buffer) {
                    Ok(0) => break,
                    Ok(read) => read,
                    Err(error) if error.kind() == ErrorKind::Interrupted => continue,
                    Err(error) => return Err(error.into()),
                };
                hasher.update(&buffer[..read]);
                output.write_all(&buffer[..read])?;
                size += read as u64;
            }
        }
        output.flush()?;
        Ok((hex::encode(hasher.finalize()), size))
    })
    .await?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn copy_files_hashed_concatenates_and_matches_hash_file() {
        let dir = std::env::temp_dir().join(format!("filehash-test-{}", cuid2::create_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let first = dir.join("first");
        let second = dir.join("second");
        std::fs::write(&first, b"hello ").unwrap();
        std::fs::write(&second, vec![b'x'; 3 * 1024 * 1024 + 7]).unwrap();
        let destination = dir.join("joined");

        let (sha256, size) = copy_files_hashed(vec![first, second], destination.clone())
            .await
            .unwrap();

        assert_eq!(size, 6 + 3 * 1024 * 1024 + 7);
        assert_eq!(std::fs::metadata(&destination).unwrap().len(), size);
        assert_eq!(sha256, hash_file(destination).await.unwrap());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
