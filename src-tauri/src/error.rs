use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Serialization error: {0}")]
    Serialization(#[from] serde_json::Error),

    #[error("Database error: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("Filesystem watcher error: {0}")]
    Watcher(String),

    #[error("Failed to resolve application path: {0}")]
    PathResolution(String),

    #[error("Invalid input: {0}")]
    InvalidInput(String),

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("Conflict: {0}")]
    Conflict(String),

    #[error("Internal lock poisoned: {0}")]
    LockPoisoned(String),
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SerializedError<'a> {
    code: &'a str,
    message: String,
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Io(_) => "IO_ERROR",
            Self::Serialization(_) => "SERIALIZATION_ERROR",
            Self::Database(_) => "DATABASE_ERROR",
            Self::Watcher(_) => "WATCHER_ERROR",
            Self::PathResolution(_) => "PATH_RESOLUTION_ERROR",
            Self::InvalidInput(_) => "INVALID_INPUT",
            Self::NotFound(_) => "NOT_FOUND",
            Self::Conflict(_) => "CONFLICT",
            Self::LockPoisoned(_) => "LOCK_POISONED",
        }
    }
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        SerializedError {
            code: self.code(),
            message: self.to_string(),
        }
        .serialize(serializer)
    }
}

#[cfg(test)]
mod tests {
    use super::AppError;

    #[test]
    fn serializes_with_code_and_message() {
        let err = AppError::InvalidInput("empty path".to_string());
        let value = serde_json::to_value(&err).expect("AppError should serialize");
        assert_eq!(value["code"], "INVALID_INPUT");
        assert_eq!(value["message"], "Invalid input: empty path");

        let conflict = AppError::Conflict("already indexed".to_string());
        let conflict_val = serde_json::to_value(&conflict).expect("Conflict should serialize");
        assert_eq!(conflict_val["code"], "CONFLICT");
    }
}
