pub mod commands;
pub mod state;

use state::AppState;
use tauri::http::{header::CONTENT_TYPE, Response, StatusCode};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app_state = AppState::from_env().expect("failed to initialize Velix AppState");

    tauri::Builder::default()
        .manage(app_state)
        .register_uri_scheme_protocol("velix", |_ctx, request| {
            let uri = request.uri().to_string();
            let body = format!(r#"{{"deep_link":"{}"}}"#, uri.replace('"', "\\\""));
            Response::builder()
                .status(StatusCode::OK)
                .header(CONTENT_TYPE, "application/json")
                .body(body.into_bytes())
                .unwrap_or_else(|_| Response::new(Vec::new()))
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_pdf,
            commands::get_doc_info,
            commands::get_page_tile,
            commands::render_region_preview,
            commands::get_page_text_layout,
            commands::probe_page_route,
            commands::extract_region_markdown,
            commands::list_annotations,
            commands::upsert_annotation,
            commands::delete_annotation,
            commands::list_pins,
            commands::upsert_pin,
            commands::delete_pin,
            commands::export_obsidian_markdown,
            commands::search_library,
            commands::list_vault_docs,
            commands::list_watched_folders,
            commands::add_watched_folder,
            commands::remove_watched_folder,
            commands::list_model_packs,
            commands::download_model_pack,
            commands::get_settings,
            commands::save_settings,
            commands::open_deep_link,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Velix");
}
