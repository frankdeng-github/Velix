pub mod commands;
pub mod state;
pub mod updater;

use state::AppState;
use tauri::http::{header::CONTENT_TYPE, Response, StatusCode};
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let res_dir = app.path().resource_dir().ok();
            let app_state = AppState::from_env_with_resource_dir(res_dir)
                .map_err(|e| format!("failed to initialize Velix AppState: {e}"))?;
            let cli_pdf = std::env::args().skip(1).find(|arg| {
                let p = std::path::Path::new(arg);
                p.is_file()
                    && p.extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
            });
            app_state.set_startup_pdf(cli_pdf);
            app.manage(app_state);
            Ok(())
        })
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
            commands::get_startup_pdf_path,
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
            commands::create_desktop_shortcut,
            commands::get_app_version,
            commands::check_for_updates,
            commands::install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Velix");
}
