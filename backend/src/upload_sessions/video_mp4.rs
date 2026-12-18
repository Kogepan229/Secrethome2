use anyhow::{Result, ensure};
use serde::Deserialize;
use std::{io::SeekFrom, path::Path};
use tokio::{
    fs::File,
    io::{AsyncReadExt, AsyncSeekExt},
    process::Command,
};

#[derive(Deserialize)]
pub(super) struct VideoProbe {
    streams: Vec<Stream>,
    pub(super) format: Format,
}

#[derive(Deserialize)]
pub(super) struct Format {
    #[serde(rename = "format_name")]
    pub(super) name: String,
    duration: Option<String>,
    #[serde(default)]
    tags: FormatTags,
}

#[derive(Default, Deserialize)]
struct FormatTags {
    major_brand: Option<String>,
}

#[derive(Deserialize)]
pub(super) struct Stream {
    codec_type: String,
    codec_name: Option<String>,
    codec_tag_string: Option<String>,
    profile: Option<String>,
    pix_fmt: Option<String>,
    #[serde(default)]
    disposition: Disposition,
}

#[derive(Default, Deserialize)]
struct Disposition {
    attached_pic: u8,
}

impl Format {
    pub(super) fn duration(&self) -> Option<f64> {
        self.duration
            .as_ref()
            .and_then(|duration| duration.parse::<f64>().ok())
            .filter(|duration| duration.is_finite() && *duration > 0.0)
    }
}

impl Stream {
    fn is_video(&self) -> bool {
        self.codec_type == "video" && self.disposition.attached_pic == 0
    }

    pub(super) fn compatible_video(&self) -> bool {
        self.codec_name.as_deref() == Some("h264")
            && matches!(self.pix_fmt.as_deref(), Some("yuv420p" | "yuvj420p"))
            && matches!(
                self.profile.as_deref(),
                Some("Constrained Baseline" | "Baseline" | "Main" | "High")
            )
    }

    pub(super) fn compatible_audio(&self) -> bool {
        self.codec_name.as_deref() == Some("aac") && self.profile.as_deref() == Some("LC")
    }
}

impl VideoProbe {
    pub(super) fn video(&self) -> Option<&Stream> {
        self.streams.iter().find(|stream| stream.is_video())
    }

    pub(super) fn audio(&self) -> Option<&Stream> {
        self.streams
            .iter()
            .find(|stream| stream.codec_type == "audio")
    }

    pub(super) fn can_keep_mp4(&self) -> bool {
        matches!(
            self.format.tags.major_brand.as_deref(),
            Some("isom" | "iso2" | "iso4" | "iso5" | "iso6" | "mp41" | "mp42" | "avc1" | "M4V ")
        ) && self
            .streams
            .iter()
            .filter(|stream| stream.is_video())
            .all(|stream| {
                stream.codec_tag_string.as_deref() == Some("avc1") && stream.compatible_video()
            })
            && self
                .streams
                .iter()
                .filter(|stream| stream.codec_type == "audio")
                .all(Stream::compatible_audio)
    }
}

pub(super) async fn probe_video(source: &Path) -> Result<VideoProbe> {
    let output = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type,codec_name,codec_tag_string,profile,pix_fmt:stream_disposition=attached_pic:format=format_name,duration:format_tags=major_brand",
            "-of",
            "json",
        ])
        .arg(source)
        .kill_on_drop(true)
        .output()
        .await?;
    ensure!(
        output.status.success(),
        "ffprobe could not read the uploaded video"
    );
    Ok(serde_json::from_slice(&output.stdout)?)
}

// Read the top-level MP4 box headers and seek over their payloads.
pub(super) async fn has_front_index(path: &Path) -> std::io::Result<bool> {
    let mut file = File::open(path).await?;
    let file_len = file.metadata().await?.len();
    let mut offset = 0;
    let mut has_moov = false;
    while file_len - offset >= 8 {
        file.seek(SeekFrom::Start(offset)).await?;
        let size = file.read_u32().await?;
        let mut kind = [0; 4];
        file.read_exact(&mut kind).await?;
        let (size, header_len) = match size {
            0 => (file_len - offset, 8),
            1 if file_len - offset >= 16 => (file.read_u64().await?, 16),
            1 => return Ok(false),
            size => (u64::from(size), 8),
        };
        if size < header_len || size > file_len - offset {
            return Ok(false);
        }
        match &kind {
            b"moov" => has_moov = size > header_len,
            b"mdat" => return Ok(has_moov && size > header_len),
            b"moof" => return Ok(false),
            _ => {}
        }
        offset += size;
    }
    Ok(false)
}

pub(super) fn playback_command(
    source: &Path,
    destination: &Path,
    copy_video: bool,
    copy_audio: bool,
) -> Command {
    let mut command = Command::new("ffmpeg");
    command
        .args(["-nostdin", "-loglevel", "error", "-i"])
        .arg(source)
        .args(["-map", "0:V:0", "-map", "0:a:0?"]);
    if copy_video {
        command.args(["-c:v", "copy"]);
    } else {
        command.args([
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-vf",
            "pad=ceil(iw/2)*2:ceil(ih/2)*2",
        ]);
    }
    if copy_audio {
        command.args(["-c:a", "copy"]);
    } else {
        command.args(["-c:a", "aac", "-profile:a", "aac_low", "-b:a", "192k"]);
    }
    command
        .args([
            "-tag:v",
            "avc1",
            "-movflags",
            "+faststart",
            "-f",
            "mp4",
            "-abort_on",
            "empty_output",
            "-progress",
            "pipe:1",
            "-nostats",
        ])
        .arg(destination);
    command
}

#[cfg(test)]
mod tests {
    use super::*;
    use cuid2::create_id;
    use std::process::Stdio;

    #[tokio::test]
    async fn front_index_requires_a_valid_moov_before_media() {
        let path = std::env::temp_dir().join(format!("mp4-index-{}", create_id()));
        let front = b"\0\0\0\x09moov\x01\0\0\0\x09mdat\x02";
        let tail = b"\0\0\0\x09mdat\x02\0\0\0\x09moov\x01";
        let extended = b"\0\0\0\x01moov\0\0\0\0\0\0\0\x11\x01\0\0\0\x09mdat\x02";
        for (boxes, expected) in [
            (front.as_slice(), true),
            (tail.as_slice(), false),
            (extended.as_slice(), true),
            (&front[..front.len() - 1], false),
        ] {
            tokio::fs::write(&path, boxes).await.unwrap();
            assert_eq!(has_front_index(&path).await.unwrap(), expected);
        }
        tokio::fs::remove_file(path).await.unwrap();
    }

    #[tokio::test]
    #[ignore = "requires FFmpeg and FFprobe with libx264, libvpx-vp9 and libopus"]
    async fn ffmpeg_produces_faststart_mp4_for_each_conversion_path() {
        let dir = std::env::temp_dir().join(format!("mp4-conversion-{}", create_id()));
        tokio::fs::create_dir(&dir).await.unwrap();
        for (index, (file_name, video_codec, audio_codec, expected)) in [
            ("ready.mp4", "libx264", "aac", (true, true, true)),
            ("tail.mp4", "libx264", "aac", (true, true, false)),
            ("input.mov", "libx264", "aac", (true, true, false)),
            ("audio.mp4", "libx264", "libopus", (true, false, false)),
            ("video.mov", "mpeg4", "aac", (false, true, false)),
            ("input.webm", "libvpx-vp9", "libopus", (false, false, false)),
        ]
        .into_iter()
        .enumerate()
        {
            let source = dir.join(file_name);
            let mut input = Command::new("ffmpeg");
            input.args([
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=s=96x64:d=0.3",
                "-f",
                "lavfi",
                "-i",
                "sine=d=0.3",
                "-c:v",
                video_codec,
                "-c:a",
                audio_codec,
            ]);
            if file_name == "ready.mp4" {
                input.args(["-movflags", "+faststart"]);
            }
            assert!(input.arg(&source).status().await.unwrap().success());

            let probe = probe_video(&source).await.unwrap();
            let copy_video = probe.video().unwrap().compatible_video();
            let copy_audio = probe.audio().unwrap().compatible_audio();
            let keep = probe.can_keep_mp4() && has_front_index(&source).await.unwrap();
            assert_eq!((copy_video, copy_audio, keep), expected, "{file_name}");
            if keep {
                continue;
            }

            let destination = dir.join(format!("output-{index}.mp4"));
            let status = playback_command(&source, &destination, copy_video, copy_audio)
                .stdout(Stdio::null())
                .status()
                .await
                .unwrap();
            assert!(status.success(), "{file_name}");
            assert!(probe_video(&destination).await.unwrap().can_keep_mp4());
            assert!(has_front_index(&destination).await.unwrap());
        }
        tokio::fs::remove_dir_all(dir).await.unwrap();
    }
}
