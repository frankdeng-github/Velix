use std::path::PathBuf;
use thiserror::Error;

/// Core error type shared across Velix crates.
#[derive(Debug, Error)]
pub enum VelixError {
    #[error("invalid deep link: {0}")]
    InvalidDeepLink(String),

    #[error("invalid rect parameter: {0}")]
    InvalidRect(String),

    #[error("data directory could not be resolved")]
    DataDirUnavailable,

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

pub type Result<T> = std::result::Result<T, VelixError>;

/// Resolves the Velix data directory:
/// 1. `VELIX_DATA_DIR`
/// 2. `$XDG_DATA_HOME/velix`
/// 3. `~/.local/share/velix`
pub fn resolve_data_dir() -> Result<PathBuf> {
    if let Ok(val) = std::env::var("VELIX_DATA_DIR") {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
        let trimmed = xdg.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed).join("velix"));
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        let trimmed = home.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed).join(".local/share/velix"));
        }
    }
    Err(VelixError::DataDirUnavailable)
}
