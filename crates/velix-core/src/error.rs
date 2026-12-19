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

/// Resolves the Velix data directory for a given OS name and environment lookup.
///
/// Precedence:
/// 1. `VELIX_DATA_DIR` on all OSes.
/// 2. Windows: `LOCALAPPDATA\velix`, `APPDATA\velix`, `USERPROFILE\AppData\Local\velix`.
/// 3. macOS: `XDG_DATA_HOME/velix` if set, else `HOME/Library/Application Support/velix`.
/// 4. Linux / other Unix: `XDG_DATA_HOME/velix`, else `HOME/.local/share/velix`.
pub fn resolve_data_dir_for(os: &str, env_get: impl Fn(&str) -> Option<String>) -> Result<PathBuf> {
    let non_empty = |key: &str| -> Option<String> {
        env_get(key).and_then(|v| {
            let trimmed = v.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        })
    };

    if let Some(val) = non_empty("VELIX_DATA_DIR") {
        return Ok(PathBuf::from(val));
    }

    match os {
        "windows" => {
            if let Some(local) = non_empty("LOCALAPPDATA") {
                return Ok(PathBuf::from(format!("{}\\velix", local.trim_end_matches(['\\', '/']))));
            }
            if let Some(roaming) = non_empty("APPDATA") {
                return Ok(PathBuf::from(format!("{}\\velix", roaming.trim_end_matches(['\\', '/']))));
            }
            if let Some(profile) = non_empty("USERPROFILE") {
                return Ok(PathBuf::from(format!(
                    "{}\\AppData\\Local\\velix",
                    profile.trim_end_matches(['\\', '/'])
                )));
            }
        }
        "macos" => {
            if let Some(xdg) = non_empty("XDG_DATA_HOME") {
                return Ok(PathBuf::from(xdg).join("velix"));
            }
            if let Some(home) = non_empty("HOME") {
                return Ok(PathBuf::from(home).join("Library/Application Support/velix"));
            }
        }
        _ => {
            if let Some(xdg) = non_empty("XDG_DATA_HOME") {
                return Ok(PathBuf::from(xdg).join("velix"));
            }
            if let Some(home) = non_empty("HOME") {
                return Ok(PathBuf::from(home).join(".local/share/velix"));
            }
        }
    }

    Err(VelixError::DataDirUnavailable)
}

/// Resolves the Velix data directory using the current OS and process environment.
pub fn resolve_data_dir() -> Result<PathBuf> {
    resolve_data_dir_for(std::env::consts::OS, |k| std::env::var(k).ok())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn env_from<'a>(pairs: &[(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
            .collect();
        move |k| map.get(k).cloned()
    }

    #[test]
    fn velix_data_dir_overrides_all_oses() {
        for os in ["linux", "macos", "windows"] {
            let dir = resolve_data_dir_for(
                os,
                env_from(&[
                    ("VELIX_DATA_DIR", "/custom/velix"),
                    ("HOME", "/home/u"),
                    ("LOCALAPPDATA", "C:\\Users\\u\\AppData\\Local"),
                ]),
            )
            .unwrap();
            assert_eq!(dir, PathBuf::from("/custom/velix"));
        }
    }

    #[test]
    fn windows_precedence() {
        let dir = resolve_data_dir_for(
            "windows",
            env_from(&[
                ("LOCALAPPDATA", "C:\\Users\\u\\AppData\\Local"),
                ("APPDATA", "C:\\Users\\u\\AppData\\Roaming"),
                ("USERPROFILE", "C:\\Users\\u"),
            ]),
        )
        .unwrap();
        assert_eq!(dir, PathBuf::from("C:\\Users\\u\\AppData\\Local\\velix"));

        let dir = resolve_data_dir_for(
            "windows",
            env_from(&[
                ("APPDATA", "C:\\Users\\u\\AppData\\Roaming"),
                ("USERPROFILE", "C:\\Users\\u"),
            ]),
        )
        .unwrap();
        assert_eq!(dir, PathBuf::from("C:\\Users\\u\\AppData\\Roaming\\velix"));

        let dir = resolve_data_dir_for(
            "windows",
            env_from(&[("USERPROFILE", "C:\\Users\\u")]),
        )
        .unwrap();
        assert_eq!(dir, PathBuf::from("C:\\Users\\u\\AppData\\Local\\velix"));
    }

    #[test]
    fn macos_and_linux_precedence() {
        let mac_xdg = resolve_data_dir_for(
            "macos",
            env_from(&[("XDG_DATA_HOME", "/tmp/xdg"), ("HOME", "/Users/u")]),
        )
        .unwrap();
        assert_eq!(mac_xdg, PathBuf::from("/tmp/xdg/velix"));

        let mac_home = resolve_data_dir_for("macos", env_from(&[("HOME", "/Users/u")])).unwrap();
        assert_eq!(mac_home, PathBuf::from("/Users/u/Library/Application Support/velix"));

        let lin_xdg = resolve_data_dir_for(
            "linux",
            env_from(&[("XDG_DATA_HOME", "/tmp/xdg"), ("HOME", "/home/u")]),
        )
        .unwrap();
        assert_eq!(lin_xdg, PathBuf::from("/tmp/xdg/velix"));

        let lin_home = resolve_data_dir_for("linux", env_from(&[("HOME", "/home/u")])).unwrap();
        assert_eq!(lin_home, PathBuf::from("/home/u/.local/share/velix"));

        assert!(resolve_data_dir_for("linux", env_from(&[])).is_err());
    }
}
