use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    #[default]
    Dark,
    Light,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ViewMode {
    #[default]
    List,
    Grid,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UiPreferences {
    pub theme: ThemeMode,
    pub sidebar_collapsed: bool,
    pub inspector_collapsed: bool,
    pub default_view_mode: ViewMode,
}

impl Default for UiPreferences {
    fn default() -> Self {
        Self {
            theme: ThemeMode::Dark,
            sidebar_collapsed: false,
            inspector_collapsed: false,
            default_view_mode: ViewMode::List,
        }
    }
}

pub fn preferences_file_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("preferences.json")
}

pub fn load_preferences_from_path(path: &Path) -> Result<UiPreferences, AppError> {
    if !path.exists() {
        return Ok(UiPreferences::default());
    }

    let raw = fs::read_to_string(path)?;
    if raw.trim().is_empty() {
        return Err(AppError::InvalidInput(
            "Preferences file is empty".to_string(),
        ));
    }

    let prefs = serde_json::from_str::<UiPreferences>(&raw)?;
    Ok(prefs)
}

pub fn save_preferences_atomic(path: &Path, prefs: &UiPreferences) -> Result<(), AppError> {
    let parent = path.parent().ok_or_else(|| {
        AppError::PathResolution("Preferences path has no parent directory".to_string())
    })?;
    fs::create_dir_all(parent)?;

    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| AppError::PathResolution("Invalid preferences filename".to_string()))?;

    let tmp_path = parent.join(format!(".{file_name}.tmp.{}", std::process::id()));
    let payload = serde_json::to_vec_pretty(prefs)?;

    {
        let mut file = File::create(&tmp_path)?;
        file.write_all(&payload)?;
        file.write_all(b"\n")?;
        file.sync_all()?;
    }

    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(AppError::Io(err));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        load_preferences_from_path, save_preferences_atomic, ThemeMode, UiPreferences, ViewMode,
    };
    use crate::error::AppError;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn returns_defaults_when_file_missing() {
        let dir = tempdir().expect("tempdir");
        let path = dir.path().join("preferences.json");

        let prefs = load_preferences_from_path(&path).expect("should return defaults");
        assert_eq!(prefs, UiPreferences::default());
    }

    #[test]
    fn saves_atomically_and_round_trips() {
        let dir = tempdir().expect("tempdir");
        let path = dir.path().join("nested").join("preferences.json");

        let custom = UiPreferences {
            theme: ThemeMode::Light,
            sidebar_collapsed: true,
            inspector_collapsed: true,
            default_view_mode: ViewMode::Grid,
        };

        save_preferences_atomic(&path, &custom).expect("save should succeed");
        let loaded = load_preferences_from_path(&path).expect("load should succeed");
        assert_eq!(loaded, custom);

        // Overwrite cleanly and ensure no leftover temp files remain.
        let updated = UiPreferences {
            theme: ThemeMode::Dark,
            sidebar_collapsed: false,
            inspector_collapsed: true,
            default_view_mode: ViewMode::List,
        };
        save_preferences_atomic(&path, &updated).expect("overwrite should succeed");
        let reloaded = load_preferences_from_path(&path).expect("reload should succeed");
        assert_eq!(reloaded, updated);

        let entries: Vec<_> = fs::read_dir(path.parent().unwrap())
            .unwrap()
            .filter_map(Result::ok)
            .collect();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].file_name(), "preferences.json");
    }

    #[test]
    fn rejects_invalid_json() {
        let dir = tempdir().expect("tempdir");
        let path = dir.path().join("preferences.json");
        fs::write(&path, "{ invalid json").unwrap();

        let err = load_preferences_from_path(&path).expect_err("invalid json must error");
        assert!(matches!(err, AppError::Serialization(_)));
    }
}
