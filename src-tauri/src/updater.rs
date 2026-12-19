use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

const ALLOWED_EXTENSIONS: &[&str] = &[".rpm", ".deb", ".AppImage", ".dmg", ".exe", ".msi", ".tar.gz"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub has_update: bool,
    pub skipped: bool,
    pub release_name: Option<String>,
    pub release_notes: Option<String>,
    pub published_at: Option<String>,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub release_url: Option<String>,
    pub source_endpoint: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdateInstallResult {
    pub launched: bool,
    pub file_path: Option<String>,
    pub message: String,
    pub fallback_command: Option<String>,
}

/// Parses a `major.minor.patch` semver string (stripping optional leading `v` and pre-release/build suffix).
pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    let core = trimmed.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

/// Returns `true` if `latest` is strictly newer than `current`.
pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver(current), parse_semver(latest)) {
        (Some(c), Some(l)) => l > c,
        _ => false,
    }
}

/// Validates and sanitizes an installer asset filename.
pub fn sanitize_asset_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("empty asset name".to_string());
    }
    if trimmed.contains("..") || trimmed.contains('/') || trimmed.contains('\\') {
        return Err(format!("invalid path characters in asset name: {trimmed}"));
    }
    let lower = trimmed.to_ascii_lowercase();
    if !ALLOWED_EXTENSIONS
        .iter()
        .any(|ext| lower.ends_with(&ext.to_ascii_lowercase()))
    {
        return Err(format!("unsupported installer extension: {trimmed}"));
    }
    Ok(trimmed.to_string())
}

fn current_target_hint() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos-dmg"
    } else if cfg!(target_os = "windows") {
        "windows-nsis"
    } else if Path::new("/usr/bin/rpm").exists() {
        "linux-rpm"
    } else {
        "linux-deb"
    }
}

fn pick_asset_from_list(assets: &[Value], target_hint: &str) -> Option<(String, String)> {
    let preferred_exts: &[&str] = match target_hint {
        "linux-rpm" => &[".rpm", ".deb", ".appimage"],
        "linux-deb" => &[".deb", ".rpm", ".appimage"],
        "macos-dmg" => &[".dmg", ".tar.gz"],
        "windows-nsis" => &[".exe", ".msi"],
        _ => &[".rpm", ".deb", ".dmg", ".exe", ".msi", ".appimage"],
    };

    for ext in preferred_exts {
        for asset in assets {
            let name = asset
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or_default();
            let url = asset
                .get("browser_download_url")
                .and_then(|v| v.as_str())
                .unwrap_or_default();
            if !name.is_empty()
                && !url.is_empty()
                && name.to_ascii_lowercase().ends_with(ext)
            {
                return Some((name.to_string(), url.to_string()));
            }
        }
    }
    None
}

fn pick_tauri_platform_asset(platforms: &serde_json::Map<String, Value>, target_hint: &str) -> Option<(String, String)> {
    let keys: &[&str] = match target_hint {
        "linux-rpm" => &["linux-x86_64-rpm", "linux-x86_64", "linux-x86_64-deb"],
        "linux-deb" => &["linux-x86_64-deb", "linux-x86_64", "linux-x86_64-rpm"],
        "macos-dmg" => &["darwin-aarch64", "darwin-x86_64"],
        "windows-nsis" => &["windows-x86_64"],
        _ => &["linux-x86_64"],
    };
    for key in keys {
        if let Some(entry) = platforms.get(*key) {
            if let Some(url) = entry.get("url").and_then(|v| v.as_str()) {
                let name = url
                    .rsplit('/')
                    .next()
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Velix-update.rpm")
                    .to_string();
                return Some((name, url.to_string()));
            }
        }
    }
    None
}

/// Parses either a Tauri `latest.json` manifest or a Forgejo/GitHub Releases API JSON payload.
pub fn parse_release_payload(
    body: &str,
    current_version: &str,
    skipped_version: Option<&str>,
    source_endpoint: &str,
    target_hint: &str,
) -> UpdateCheckResult {
    let parsed: Value = match serde_json::from_str(body) {
        Ok(v) => v,
        Err(e) => {
            return UpdateCheckResult {
                current_version: current_version.to_string(),
                latest_version: None,
                has_update: false,
                skipped: false,
                release_name: None,
                release_notes: None,
                published_at: None,
                download_url: None,
                asset_name: None,
                release_url: None,
                source_endpoint: source_endpoint.to_string(),
                error: Some(format!("invalid release JSON: {e}")),
            };
        }
    };

    // Detect Tauri latest.json (`version` + `platforms`) vs Forgejo/GitHub (`tag_name` + `assets`)
    let (latest_raw, release_name, release_notes, published_at, release_url, asset_pair) =
        if let Some(platforms) = parsed.get("platforms").and_then(|v| v.as_object()) {
            let ver = parsed
                .get("version")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let notes = parsed
                .get("notes")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let pub_date = parsed
                .get("pub_date")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let pair = pick_tauri_platform_asset(platforms, target_hint);
            (ver, None, notes, pub_date, None, pair)
        } else {
            let ver = parsed
                .get("tag_name")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let name = parsed
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let notes = parsed
                .get("body")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let pub_date = parsed
                .get("published_at")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let html_url = parsed
                .get("html_url")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let pair = parsed
                .get("assets")
                .and_then(|v| v.as_array())
                .and_then(|arr| pick_asset_from_list(arr, target_hint));
            (ver, name, notes, pub_date, html_url, pair)
        };

    let latest_clean = latest_raw
        .as_deref()
        .map(|s| s.trim().trim_start_matches(['v', 'V']).to_string());
    let has_update = latest_clean
        .as_deref()
        .is_some_and(|l| is_newer_version(current_version, l));
    let skipped = has_update
        && skipped_version.is_some_and(|s| {
            let s_clean = s.trim().trim_start_matches(['v', 'V']);
            latest_clean.as_deref() == Some(s_clean)
        });

    let (asset_name, download_url) = match asset_pair {
        Some((n, u)) => (Some(n), Some(u)),
        None => (None, None),
    };

    UpdateCheckResult {
        current_version: current_version.to_string(),
        latest_version: latest_clean,
        has_update,
        skipped,
        release_name,
        release_notes,
        published_at,
        download_url,
        asset_name,
        release_url,
        source_endpoint: source_endpoint.to_string(),
        error: None,
    }
}

fn empty_result(endpoint: &str, error: Option<String>) -> UpdateCheckResult {
    UpdateCheckResult {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: None,
        has_update: false,
        skipped: false,
        release_name: None,
        release_notes: None,
        published_at: None,
        download_url: None,
        asset_name: None,
        release_url: None,
        source_endpoint: endpoint.to_string(),
        error,
    }
}

/// Checks `endpoint` (`http://`, `https://`, `file://`, or local path) for updates.
pub fn check_for_updates(
    endpoint: &str,
    skipped_version: Option<&str>,
    force: bool,
) -> UpdateCheckResult {
    let trimmed = endpoint.trim();
    if trimmed.is_empty() {
        return empty_result(trimmed, Some("update endpoint is empty".to_string()));
    }

    let body = if let Some(path_str) = trimmed.strip_prefix("file://") {
        match fs::read_to_string(path_str) {
            Ok(s) => s,
            Err(e) => return empty_result(trimmed, Some(format!("failed to read manifest: {e}"))),
        }
    } else if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        match fs::read_to_string(trimmed) {
            Ok(s) => s,
            Err(e) => return empty_result(trimmed, Some(format!("failed to read manifest: {e}"))),
        }
    } else {
        let agent = ureq::AgentBuilder::new()
            .timeout(Duration::from_secs(6))
            .build();
        match agent
            .get(trimmed)
            .set("Accept", "application/json")
            .set("User-Agent", &format!("Velix/{CURRENT_VERSION}"))
            .call()
        {
            Ok(resp) => match resp.into_string() {
                Ok(s) => s,
                Err(e) => {
                    return empty_result(trimmed, Some(format!("failed to read response: {e}")))
                }
            },
            Err(ureq::Error::Status(404, _)) => return empty_result(trimmed, None),
            Err(e) => return empty_result(trimmed, Some(format!("update check failed: {e}"))),
        }
    };

    let effective_skip = if force { None } else { skipped_version };
    parse_release_payload(
        &body,
        CURRENT_VERSION,
        effective_skip,
        trimmed,
        current_target_hint(),
    )
}

fn download_to_path(url: &str, dest: &Path) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("failed to create update dir: {e}"))?;
    }
    if let Some(local_path) = url.strip_prefix("file://") {
        fs::copy(local_path, dest).map_err(|e| format!("failed to copy update file: {e}"))?;
        return Ok(());
    }
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err(format!("unsupported URL scheme: {url}"));
    }

    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(60))
        .build();
    let resp = agent
        .get(url)
        .set("User-Agent", &format!("Velix/{CURRENT_VERSION}"))
        .call()
        .map_err(|e| format!("download failed: {e}"))?;
    let mut reader = resp.into_reader();
    let mut buf = Vec::new();
    reader
        .read_to_end(&mut buf)
        .map_err(|e| format!("failed reading update stream: {e}"))?;
    fs::write(dest, buf).map_err(|e| format!("failed writing update file: {e}"))?;
    Ok(())
}

/// Downloads the installer asset to `std::env::temp_dir().join("velix-updates")` and launches
/// the platform installer (or falls back to opening `release_url`).
pub fn download_and_apply_update(
    download_url: Option<&str>,
    release_url: Option<&str>,
    asset_name: Option<&str>,
) -> Result<UpdateInstallResult, String> {
    let Some(url) = download_url.map(str::trim).filter(|s| !s.is_empty()) else {
        if let Some(rel) = release_url.map(str::trim).filter(|s| !s.is_empty()) {
            #[cfg(target_os = "macos")]
            let _ = Command::new("open").arg(rel).spawn();
            #[cfg(target_os = "windows")]
            let _ = Command::new("cmd").args(["/C", "start", "", rel]).spawn();
            #[cfg(target_os = "linux")]
            let _ = Command::new("xdg-open").arg(rel).spawn();
            return Ok(UpdateInstallResult {
                launched: true,
                file_path: None,
                message: "Opened release page in browser.".to_string(),
                fallback_command: None,
            });
        }
        return Err("no download_url or release_url available".to_string());
    };

    let inferred_name = asset_name
        .filter(|s| !s.trim().is_empty())
        .or_else(|| url.rsplit('/').next())
        .unwrap_or("");
    let safe_name = sanitize_asset_name(inferred_name)?;
    let dest: PathBuf = std::env::temp_dir().join("velix-updates").join(&safe_name);
    download_to_path(url, &dest)?;

    let dest_str = dest.to_string_lossy().to_string();
    let lower = safe_name.to_ascii_lowercase();

    #[cfg(target_os = "linux")]
    {
        if lower.ends_with(".rpm") {
            let fallback = format!("sudo dnf install -y --nogpgcheck '{dest_str}'");
            let spawned = Command::new("pkexec")
                .args(["dnf", "install", "-y", "--nogpgcheck", &dest_str])
                .spawn()
                .is_ok();
            return Ok(UpdateInstallResult {
                launched: spawned,
                file_path: Some(dest_str),
                message: if spawned {
                    "Launched RPM installer.".to_string()
                } else {
                    "Downloaded RPM package. Run the command below to install.".to_string()
                },
                fallback_command: Some(fallback),
            });
        }
        if lower.ends_with(".deb") {
            let fallback = format!("sudo apt-get install -y '{dest_str}'");
            let spawned = Command::new("pkexec")
                .args(["apt-get", "install", "-y", &dest_str])
                .spawn()
                .is_ok();
            return Ok(UpdateInstallResult {
                launched: spawned,
                file_path: Some(dest_str),
                message: if spawned {
                    "Launched DEB installer.".to_string()
                } else {
                    "Downloaded DEB package. Run the command below to install.".to_string()
                },
                fallback_command: Some(fallback),
            });
        }
    }

    #[cfg(target_os = "macos")]
    {
        let spawned = Command::new("open").arg(&dest_str).spawn().is_ok();
        return Ok(UpdateInstallResult {
            launched: spawned,
            file_path: Some(dest_str),
            message: "Opened installer.".to_string(),
            fallback_command: None,
        });
    }

    #[cfg(target_os = "windows")]
    {
        let spawned = Command::new("cmd")
            .args(["/C", "start", "", &dest_str])
            .spawn()
            .is_ok();
        return Ok(UpdateInstallResult {
            launched: spawned,
            file_path: Some(dest_str),
            message: "Launched installer.".to_string(),
            fallback_command: None,
        });
    }

    #[allow(unreachable_code)]
    Ok(UpdateInstallResult {
        launched: false,
        file_path: Some(dest_str.clone()),
        message: "Downloaded update package.".to_string(),
        fallback_command: Some(format!("open '{dest_str}'")),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn semver_comparison_works() {
        assert_eq!(parse_semver("v0.2.1"), Some((0, 2, 1)));
        assert_eq!(parse_semver("1.0.0-beta.1"), Some((1, 0, 0)));
        assert!(is_newer_version("0.1.0", "0.2.0"));
        assert!(is_newer_version("0.1.0", "v0.1.1"));
        assert!(!is_newer_version("0.1.0", "0.1.0"));
        assert!(!is_newer_version("0.2.0", "0.1.9"));
    }

    #[test]
    fn sanitize_asset_name_rejects_traversal_and_bad_ext() {
        assert_eq!(
            sanitize_asset_name("Velix-0.2.0-1.x86_64.rpm").unwrap(),
            "Velix-0.2.0-1.x86_64.rpm"
        );
        assert!(sanitize_asset_name("../Velix.rpm").is_err());
        assert!(sanitize_asset_name("dir/Velix.rpm").is_err());
        assert!(sanitize_asset_name("Velix.sh").is_err());
        assert!(sanitize_asset_name("").is_err());
    }

    #[test]
    fn parses_forgejo_github_release_and_picks_asset() {
        let payload = r#"{
            "tag_name": "v0.2.0",
            "name": "Velix 0.2.0",
            "body": "Auto-updater added",
            "published_at": "2026-12-19T00:00:00Z",
            "html_url": "http://127.0.0.1:13000/frank/Velix/releases/tag/v0.2.0",
            "assets": [
                {"name": "Velix_0.2.0_amd64.deb", "browser_download_url": "http://example/velix.deb"},
                {"name": "Velix-0.2.0-1.x86_64.rpm", "browser_download_url": "http://example/velix.rpm"}
            ]
        }"#;

        let rpm_res = parse_release_payload(payload, "0.1.0", None, "http://api", "linux-rpm");
        assert!(rpm_res.has_update);
        assert!(!rpm_res.skipped);
        assert_eq!(rpm_res.latest_version.as_deref(), Some("0.2.0"));
        assert_eq!(rpm_res.asset_name.as_deref(), Some("Velix-0.2.0-1.x86_64.rpm"));

        let deb_res = parse_release_payload(payload, "0.1.0", Some("0.2.0"), "http://api", "linux-deb");
        assert!(deb_res.has_update);
        assert!(deb_res.skipped);
        assert_eq!(deb_res.asset_name.as_deref(), Some("Velix_0.2.0_amd64.deb"));
    }

    #[test]
    fn parses_tauri_latest_json() {
        let payload = r#"{
            "version": "0.3.0",
            "notes": "Performance improvements",
            "pub_date": "2026-12-20T00:00:00Z",
            "platforms": {
                "linux-x86_64-rpm": {"url": "http://example/Velix-0.3.0-1.x86_64.rpm"}
            }
        }"#;

        let res = parse_release_payload(payload, "0.1.0", None, "file:///latest.json", "linux-rpm");
        assert!(res.has_update);
        assert_eq!(res.latest_version.as_deref(), Some("0.3.0"));
        assert_eq!(res.asset_name.as_deref(), Some("Velix-0.3.0-1.x86_64.rpm"));
    }

    #[test]
    fn file_manifest_check_respects_skipped_and_force() {
        let dir = tempdir().unwrap();
        let manifest = dir.path().join("latest.json");
        fs::write(
            &manifest,
            r#"{"version":"9.9.9","notes":"Major release","platforms":{"linux-x86_64-rpm":{"url":"file:///tmp/x.rpm"}}}"#,
        )
        .unwrap();
        let endpoint = format!("file://{}", manifest.to_string_lossy());

        let skipped = check_for_updates(&endpoint, Some("9.9.9"), false);
        assert!(skipped.has_update);
        assert!(skipped.skipped);

        let forced = check_for_updates(&endpoint, Some("9.9.9"), true);
        assert!(forced.has_update);
        assert!(!forced.skipped);
    }
}
