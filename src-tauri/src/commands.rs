use std::path::Path;

use tauri::ipc::Response;
use tauri::State;
use velix_core::{AnnotationRecord, NormalizedRect, PinRecord};
use velix_index::{AppSettings, DetailedSearchResponse};
use velix_pdf::ModelPackEntry;

use crate::state::{AppState, DocumentSummaryDto, WatchedFolderDto};

#[tauri::command]
pub fn get_startup_pdf_path(state: State<'_, AppState>) -> Option<String> {
    state.take_startup_pdf()
}

#[tauri::command]
pub fn open_pdf(state: State<'_, AppState>, path: String) -> Result<DocumentSummaryDto, String> {
    state.open_pdf(Path::new(&path))
}

#[tauri::command]
pub fn get_doc_info(state: State<'_, AppState>, doc_hash: String) -> Result<serde_json::Value, String> {
    let info = state.get_doc_info(&doc_hash)?;
    serde_json::to_value(info).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_page_tile(
    state: State<'_, AppState>,
    doc_hash: String,
    page: u32,
    width: u32,
    height: u32,
    auto_crop: Option<bool>,
) -> Result<Response, String> {
    let page_index = page.saturating_sub(1);
    let bytes = state.render_tile_bytes(&doc_hash, page_index, width, height, auto_crop)?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub fn render_region_preview(
    state: State<'_, AppState>,
    doc_hash: String,
    page: u32,
    rect: NormalizedRect,
    max_dim: Option<u32>,
) -> Result<Response, String> {
    let page_index = page.saturating_sub(1);
    let png = state.render_region_preview(&doc_hash, page_index, rect, max_dim.unwrap_or(512))?;
    Ok(Response::new(png))
}

#[tauri::command]
pub fn get_page_text_layout(
    state: State<'_, AppState>,
    doc_hash: String,
    page: u32,
) -> Result<serde_json::Value, String> {
    let layout = state
        .pdf
        .extract_text_layout(&doc_hash, page.saturating_sub(1))
        .map_err(|e| e.to_string())?;
    serde_json::to_value(layout).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn probe_page_route(
    state: State<'_, AppState>,
    doc_hash: String,
    page: u32,
) -> Result<serde_json::Value, String> {
    let metrics = state
        .pdf
        .probe_page(&doc_hash, page.saturating_sub(1))
        .map_err(|e| e.to_string())?;
    serde_json::to_value(metrics).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn extract_region_markdown(
    state: State<'_, AppState>,
    doc_hash: String,
    page: u32,
    rect: NormalizedRect,
) -> Result<velix_core::ExtractionResult, String> {
    state.extract_region_markdown(&doc_hash, page.saturating_sub(1), rect)
}

#[tauri::command]
pub fn list_annotations(
    state: State<'_, AppState>,
    doc_hash: String,
) -> Result<Vec<AnnotationRecord>, String> {
    state.list_annotations(&doc_hash)
}

#[tauri::command]
pub fn upsert_annotation(
    state: State<'_, AppState>,
    annotation: AnnotationRecord,
) -> Result<AnnotationRecord, String> {
    state.upsert_annotation(annotation)
}

#[tauri::command]
pub fn delete_annotation(
    state: State<'_, AppState>,
    doc_hash: String,
    id: String,
) -> Result<String, String> {
    state.delete_annotation(&doc_hash, &id)
}

#[tauri::command]
pub fn list_pins(state: State<'_, AppState>, doc_hash: String) -> Result<Vec<PinRecord>, String> {
    state.list_pins(&doc_hash)
}

#[tauri::command]
pub fn upsert_pin(state: State<'_, AppState>, pin: PinRecord) -> Result<PinRecord, String> {
    state.upsert_pin(pin)
}

#[tauri::command]
pub fn delete_pin(
    state: State<'_, AppState>,
    doc_hash: String,
    id: String,
) -> Result<String, String> {
    state.delete_pin(&doc_hash, &id)
}

#[tauri::command]
pub fn export_obsidian_markdown(
    state: State<'_, AppState>,
    doc_hash: String,
) -> Result<String, String> {
    state.export_obsidian_markdown(&doc_hash)
}

#[tauri::command]
pub fn search_library(
    state: State<'_, AppState>,
    query: String,
    notes_only: bool,
) -> Result<DetailedSearchResponse, String> {
    state.search_library(&query, notes_only)
}

#[tauri::command]
pub fn list_vault_docs(state: State<'_, AppState>) -> Result<Vec<DocumentSummaryDto>, String> {
    state.list_vault_docs()
}

#[tauri::command]
pub fn list_watched_folders(state: State<'_, AppState>) -> Result<Vec<WatchedFolderDto>, String> {
    state.list_watched_folders()
}

#[tauri::command]
pub fn add_watched_folder(
    state: State<'_, AppState>,
    path: String,
    read_only: bool,
) -> Result<WatchedFolderDto, String> {
    state.add_watched_folder(&path, read_only)
}

#[tauri::command]
pub fn remove_watched_folder(state: State<'_, AppState>, path: String) -> Result<String, String> {
    state.remove_watched_folder(&path)
}

#[tauri::command]
pub fn list_model_packs(state: State<'_, AppState>) -> Result<Vec<ModelPackEntry>, String> {
    Ok(state.list_model_packs())
}

#[tauri::command]
pub fn download_model_pack(pack_id: String) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({ "id": pack_id, "installed": false }))
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.get_settings()
}

#[tauri::command]
pub fn save_settings(state: State<'_, AppState>, settings: AppSettings) -> Result<(), String> {
    state.save_settings(settings)
}

#[tauri::command]
pub fn open_deep_link(
    state: State<'_, AppState>,
    uri: String,
) -> Result<serde_json::Value, String> {
    let parsed = state.parse_deep_link(&uri)?;
    Ok(serde_json::json!({
        "doc_hash": parsed.doc.as_str(),
        "page": parsed.page,
        "rect": parsed.rect,
    }))
}

#[tauri::command]
pub fn create_desktop_shortcut() -> Result<String, String> {
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;
        let home = std::env::var("HOME").map_err(|e| format!("HOME not set: {e}"))?;
        let desktop_dir = ["Desktop", "桌面"]
            .iter()
            .map(|name| std::path::PathBuf::from(&home).join(name))
            .find(|p| p.is_dir())
            .unwrap_or_else(|| std::path::PathBuf::from(&home).join("Desktop"));
        std::fs::create_dir_all(&desktop_dir).map_err(|e| e.to_string())?;
        let dest = desktop_dir.join("Velix.desktop");
        let content = "[Desktop Entry]\n\
Version=1.0\n\
Type=Application\n\
Name=Velix\n\
Comment=Local-first PDF reading and Markdown extraction workbench\n\
Exec=velix-tauri\n\
Icon=/usr/share/icons/hicolor/128x128/apps/velix-tauri.png\n\
Terminal=false\n\
Categories=Office;\n\
StartupNotify=true\n\
StartupWMClass=velix-tauri\n";
        std::fs::write(&dest, content).map_err(|e| e.to_string())?;
        let mut perms = std::fs::metadata(&dest).map_err(|e| e.to_string())?.permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(&dest, perms).map_err(|e| e.to_string())?;
        Ok(dest.to_string_lossy().to_string())
    }
    #[cfg(target_os = "macos")]
    {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let app_path = exe
            .ancestors()
            .find(|p| p.extension().and_then(|s| s.to_str()) == Some("app"))
            .ok_or_else(|| "Not running inside a .app bundle".to_string())?;
        let script = format!(
            "tell application \"Finder\" to make new alias file to POSIX file \"{}\" at desktop",
            app_path.display()
        );
        let status = std::process::Command::new("osascript")
            .args(["-e", &script])
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() {
            Ok("~/Desktop/Velix".to_string())
        } else {
            Err("osascript failed to create Desktop alias".to_string())
        }
    }
    #[cfg(target_os = "windows")]
    {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let script = format!(
            "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut([Environment]::GetFolderPath('Desktop') + '\\Velix.lnk'); $s.TargetPath = '{}'; $s.Save()",
            exe.display()
        );
        let status = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", &script])
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() {
            Ok("Desktop\\Velix.lnk".to_string())
        } else {
            Err("PowerShell failed to create Desktop shortcut".to_string())
        }
    }
}

#[tauri::command]
pub fn get_app_version() -> String {
    crate::updater::CURRENT_VERSION.to_string()
}

#[tauri::command]
pub async fn check_for_updates(
    state: State<'_, AppState>,
    force: Option<bool>,
    endpoint: Option<String>,
) -> Result<crate::updater::UpdateCheckResult, String> {
    let settings = state.get_settings().map_err(|e| e.to_string())?;
    let endpoint = endpoint
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(settings.update_endpoint);
    let skipped = settings.skipped_version;
    let force_flag = force.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        crate::updater::check_for_updates(&endpoint, skipped.as_deref(), force_flag)
    })
    .await
    .map_err(|e| format!("update check task failed: {e}"))
}

#[tauri::command]
pub async fn install_update(
    download_url: Option<String>,
    release_url: Option<String>,
    asset_name: Option<String>,
) -> Result<crate::updater::UpdateInstallResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::updater::download_and_apply_update(
            download_url.as_deref(),
            release_url.as_deref(),
            asset_name.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("update install task failed: {e}"))?
}
