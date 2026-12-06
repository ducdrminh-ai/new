use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::time::SystemTime;

use chrono::{DateTime, Utc};
use sha2::{Digest, Sha256};

use crate::db::files::FileCategory;
use crate::error::AppError;
use crate::indexer::classifier::{classify_file, is_plain_text_document};

const MAX_HASH_BYTES: u64 = 50 * 1024 * 1024;
const HASH_SAMPLE_BYTES: usize = 4096;
const MAX_TEXT_READ_BYTES: u64 = 256 * 1024;
const MAX_FTS_TEXT_BYTES: usize = 32 * 1024;

#[derive(Debug, Clone)]
pub struct ExtractedMetadata {
    pub path: String,
    pub parent_dir: String,
    pub name: String,
    pub stem: String,
    pub extension: String,
    pub category: FileCategory,
    pub mime_type: Option<String>,
    pub size_bytes: u64,
    pub created_at: Option<String>,
    pub modified_at: Option<String>,
    pub fs_dev: Option<u64>,
    pub fs_ino: Option<u64>,
}

fn system_time_to_rfc3339(time: SystemTime) -> String {
    DateTime::<Utc>::from(time).to_rfc3339()
}

#[cfg(unix)]
fn extract_unix_identity(meta: &fs::Metadata) -> (Option<u64>, Option<u64>) {
    use std::os::unix::fs::MetadataExt;
    (Some(meta.dev()), Some(meta.ino()))
}

#[cfg(not(unix))]
fn extract_unix_identity(_meta: &fs::Metadata) -> (Option<u64>, Option<u64>) {
    (None, None)
}

pub fn extract_file_metadata(
    path: &Path,
    fs_meta: &fs::Metadata,
) -> Result<ExtractedMetadata, AppError> {
    let path_str = path.to_string_lossy().into_owned();
    let parent_dir = path
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();

    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| path_str.clone());

    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| name.clone());

    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let (category, mime_type) = classify_file(path);
    let size_bytes = fs_meta.len();
    let created_at = fs_meta.created().ok().map(system_time_to_rfc3339);
    let modified_at = fs_meta.modified().ok().map(system_time_to_rfc3339);
    let (fs_dev, fs_ino) = extract_unix_identity(fs_meta);

    Ok(ExtractedMetadata {
        path: path_str,
        parent_dir,
        name,
        stem,
        extension,
        category,
        mime_type,
        size_bytes,
        created_at,
        modified_at,
        fs_dev,
        fs_ino,
    })
}

pub fn compute_sampled_hash(path: &Path, size_bytes: u64) -> Option<String> {
    if size_bytes > MAX_HASH_BYTES {
        return None;
    }

    let mut file = File::open(path).ok()?;
    let mut hasher = Sha256::new();
    hasher.update(size_bytes.to_le_bytes());

    let mut head = vec![0u8; HASH_SAMPLE_BYTES];
    let head_read = file.read(&mut head).ok()?;
    hasher.update(&head[..head_read]);

    if size_bytes > HASH_SAMPLE_BYTES as u64 {
        let tail_offset = size_bytes.saturating_sub(HASH_SAMPLE_BYTES as u64);
        if file.seek(SeekFrom::Start(tail_offset)).is_ok() {
            let mut tail = vec![0u8; HASH_SAMPLE_BYTES];
            if let Ok(tail_read) = file.read(&mut tail) {
                hasher.update(&tail[..tail_read]);
            }
        }
    }

    Some(hex::encode(hasher.finalize()))
}

pub fn extract_indexable_text(
    path: &Path,
    category: FileCategory,
    size_bytes: u64,
) -> Option<String> {
    let should_read = match category {
        FileCategory::Code => true,
        FileCategory::Document => is_plain_text_document(path),
        _ => false,
    };

    if !should_read || size_bytes == 0 || size_bytes > MAX_TEXT_READ_BYTES {
        return None;
    }

    let bytes = fs::read(path).ok()?;
    if bytes.contains(&0) {
        return None;
    }

    let text = String::from_utf8_lossy(&bytes);
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }

    if trimmed.len() <= MAX_FTS_TEXT_BYTES {
        return Some(trimmed.to_string());
    }

    let mut end = MAX_FTS_TEXT_BYTES;
    while end > 0 && !trimmed.is_char_boundary(end) {
        end -= 1;
    }
    Some(trimmed[..end].to_string())
}
