use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// Local JSON settings persisted at `<data_dir>/settings.json`.
///
/// NOTE: Never log or commit `byok_api_key`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppSettings {
    pub theme: String,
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
