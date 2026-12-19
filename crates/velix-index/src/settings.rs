use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

fn default_language() -> String {
    "zh-CN".to_string()
}

/// Local JSON settings persisted at `<data_dir>/settings.json`.
///
/// NOTE: Never log or commit `byok_api_key`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppSettings {
    pub theme: String,
    #[serde(default = "default_language")]
    pub language: String,
    pub auto_crop_default: bool,
    pub byok_endpoint: Option<String>,
    pub byok_model: Option<String>,
    pub byok_api_key: Option<String>,
    pub obsidian_export_folder: Option<String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "paper".to_string(),
            language: default_language(),
            auto_crop_default: true,
            byok_endpoint: None,
            byok_model: None,
            byok_api_key: None,
            obsidian_export_folder: None,
        }
    }
}

pub struct SettingsStore {
    path: PathBuf,
}

impl SettingsStore {
    pub fn open(data_dir: Option<&Path>) -> Self {
        let base = match data_dir {
            Some(p) => p.to_path_buf(),
            None => velix_core::resolve_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("velix-data")),
        };
        Self {
            path: base.join("settings.json"),
        }
    }

    pub fn load(&self) -> io::Result<AppSettings> {
        if !self.path.exists() {
            return Ok(AppSettings::default());
        }
        let data = fs::read_to_string(&self.path)?;
        serde_json::from_str(&data).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))
    }

    pub fn save(&self, settings: &AppSettings) -> io::Result<()> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }
        let json = serde_json::to_string_pretty(settings)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, json)?;
        fs::rename(&tmp, &self.path)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn legacy_settings_missing_language_defaults_to_zh_cn() {
        let legacy_json = r#"{
            "theme": "dusk",
            "auto_crop_default": false,
            "byok_endpoint": null,
            "byok_model": null,
            "byok_api_key": null,
            "obsidian_export_folder": null
        }"#;
        let parsed: AppSettings = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(parsed.theme, "dusk");
        assert!(!parsed.auto_crop_default);
        assert_eq!(parsed.language, "zh-CN");
    }

    #[test]
    fn save_and_load_roundtrips_all_language_modes() {
        let dir = tempdir().unwrap();
        let store = SettingsStore::open(Some(dir.path()));

        for lang in ["zh-CN", "zh-en", "en"] {
            let settings = AppSettings {
                language: lang.to_string(),
                ..AppSettings::default()
            };
            store.save(&settings).unwrap();
            let loaded = store.load().unwrap();
            assert_eq!(loaded.language, lang);
        }
    }
}
