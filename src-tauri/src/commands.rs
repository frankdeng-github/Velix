use serde::{Deserialize, Serialize};
use tauri::ipc::Response;
use velix_core::DeepLink;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelPackInfo {
    pub id: String,
    pub name: String,
    pub size_label: String,
    pub license: String,
    pub role: String,
    pub installed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VelixSettingsDto {
    pub theme: String,
    pub auto_crop: bool,
    pub byok_endpoint: String,
    pub byok_model: String,
    pub byok_api_key: String,
    pub obsidian_export_dir: String,
}

/// Raw binary tile IPC (zero base64).
/// Layout: [width u32 LE, height u32 LE, elapsed_us u32 LE, ...RGBA8 pixels]
pub fn encode_tile_frame(width: u32, height: u32, elapsed_us: u32, rgba: &[u8]) -> Vec<u8> {
    let mut buf = Vec::with_capacity(12 + rgba.len());
    buf.extend_from_slice(&width.to_le_bytes());
    buf.extend_from_slice(&height.to_le_bytes());
    buf.extend_from_slice(&elapsed_us.to_le_bytes());
    buf.extend_from_slice(rgba);
    buf
}

#[tauri::command]
pub fn get_page_tile(
    _doc_hash: String,
    _page: u32,
    width: u32,
    height: u32,
) -> Response {
    let w = width.clamp(1, 2048);
    let h = height.clamp(1, 2048);
    let rgba = vec![255u8; (w * h * 4) as usize];
    Response::new(encode_tile_frame(w, h, 0, &rgba))
}

#[tauri::command]
pub fn open_pdf(path: String) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({ "path": path, "status": "pending_pdf_engine_wire" }))
}

#[tauri::command]
pub fn get_doc_info(doc_hash: String) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({ "doc_hash": doc_hash }))
}

#[tauri::command]
pub fn get_page_text_layout(doc_hash: String, page: u32) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({ "doc_hash": doc_hash, "page": page, "blocks": [] }))
}

#[tauri::command]
pub fn probe_page_route(doc_hash: String, page: u32) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "doc_hash": doc_hash,
        "page": page,
        "route": "CleanNative"
    }))
}

#[tauri::command]
pub fn extract_region_markdown(
    doc_hash: String,
    page: u32,
    rect_label: String,
) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "doc_hash": doc_hash,
        "page": page,
        "rect_label": rect_label,
        "tier": "Native",
        "elapsed_ms": 0,
        "markdown": ""
    }))
}

#[tauri::command]
pub fn list_annotations(_doc_hash: String) -> Result<Vec<serde_json::Value>, String> {
    Ok(Vec::new())
}

#[tauri::command]
pub fn upsert_annotation(annotation: serde_json::Value) -> Result<serde_json::Value, String> {
    Ok(annotation)
}

#[tauri::command]
pub fn delete_annotation(id: String) -> Result<String, String> {
    Ok(id)
}

#[tauri::command]
pub fn list_pins(_doc_hash: String) -> Result<Vec<serde_json::Value>, String> {
    Ok(Vec::new())
}

#[tauri::command]
pub fn upsert_pin(pin: serde_json::Value) -> Result<serde_json::Value, String> {
    Ok(pin)
}

#[tauri::command]
pub fn delete_pin(id: String) -> Result<String, String> {
    Ok(id)
}

#[tauri::command]
pub fn export_obsidian_markdown(doc_hash: String) -> Result<String, String> {
    Ok(format!("---\ndoc_hash: {}\n---\n", doc_hash))
}

#[tauri::command]
pub fn search_library(query: String, notes_only: bool) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "query": query,
        "notes_only": notes_only,
        "hits": [],
        "total_hits": 0,
        "total_docs": 0,
        "elapsed_ms": 0
    }))
}

#[tauri::command]
pub fn list_vault_docs() -> Result<Vec<serde_json::Value>, String> {
    Ok(Vec::new())
}

#[tauri::command]
pub fn add_watched_folder(path: String, read_only: bool) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({ "path": path, "read_only": read_only }))
}

#[tauri::command]
pub fn remove_watched_folder(path: String) -> Result<String, String> {
    Ok(path)
}

#[tauri::command]
pub fn list_model_packs() -> Result<Vec<ModelPackInfo>, String> {
    Ok(vec![
        ModelPackInfo {
            id: "rt-doclayout".into(),
            name: "RT-DocLayout / PP-DocLayoutV3".into(),
            size_label: "33M".into(),
            license: "Apache-2.0".into(),
            role: "Layout & reading-order detection".into(),
            installed: false,
        },
        ModelPackInfo {
            id: "paddleocr-vl-1.8".into(),
            name: "PaddleOCR-VL-1.8".into(),
            size_label: "0.9B".into(),
            license: "Apache-2.0".into(),
            role: "Dense formula, table & CJK OCR".into(),
            installed: false,
        },
        ModelPackInfo {
            id: "glm-ocr".into(),
            name: "GLM-OCR".into(),
            size_label: "0.9B".into(),
            license: "MIT".into(),
            role: "Multilingual document vision OCR".into(),
            installed: false,
        },
        ModelPackInfo {
            id: "lightonocr-2".into(),
            name: "LightOnOCR-2".into(),
            size_label: "1B".into(),
            license: "Apache-2.0".into(),
            role: "End-to-end page-to-Markdown".into(),
            installed: false,
        },
        ModelPackInfo {
            id: "texo".into(),
            name: "Texo".into(),
            size_label: "20M".into(),
            license: "Apache-2.0".into(),
            role: "Fast cropped equation -> LaTeX".into(),
            installed: false,
        },
    ])
}

#[tauri::command]
pub fn download_model_pack(pack_id: String) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({ "id": pack_id, "installed": false }))
}

#[tauri::command]
pub fn get_settings() -> Result<VelixSettingsDto, String> {
    Ok(VelixSettingsDto {
        theme: "light".into(),
        auto_crop: true,
        byok_endpoint: "https://api.openai.com/v1".into(),
        byok_model: "gpt-4o-mini".into(),
        byok_api_key: String::new(),
        obsidian_export_dir: "~/Obsidian/Literature".into(),
    })
}

#[tauri::command]
pub fn save_settings(_settings: VelixSettingsDto) -> Result<(), String> {
    Ok(())
}

#[tauri::command]
pub fn open_deep_link(uri: String) -> Result<serde_json::Value, String> {
    let parsed = DeepLink::parse(&uri).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "doc_hash": parsed.doc.as_str(),
        "page": parsed.page,
        "rect": parsed.rect,
    }))
}
