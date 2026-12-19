use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use velix_annotations::{
    hash_pdf_readonly, render_obsidian_markdown, AnnotationStore, ExportMetadata,
};
use velix_core::{
    resolve_data_dir, AnnotationRecord, DeepLink, DocHash, DocumentMeta, NormalizedRect,
    PageRouteClass, PinRecord, SearchQuery,
};
use velix_index::{
    AppSettings, DetailedSearchResponse, IndexDb, IndexDocument, IndexKind, SettingsStore,
    TantivyBackend,
};
use velix_pdf::{
    ModelPackEntry, ModelPackManager, NativeExtractor, PdfEngineHandle, RequestPriority,
};

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentSummaryDto {
    pub doc_hash: String,
    pub short_hash: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<u16>,
    pub page_count: u32,
    pub notes_count: u32,
    pub highlights_count: u32,
    pub formulas_count: u32,
    pub pins_count: u32,
    pub bad_cmap_pages: u32,
    pub doi: Option<String>,
    pub citekey: Option<String>,
    pub file_path: String,
    pub route_summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatchedFolderDto {
    pub path: String,
    pub doc_count: u32,
    pub read_only: bool,
}

pub struct AppState {
    pub data_dir: PathBuf,
    pub pdf: PdfEngineHandle,
    pub db: Mutex<IndexDb>,
    pub search: Mutex<TantivyBackend>,
    pub settings: Mutex<SettingsStore>,
    pub open_paths: Mutex<HashMap<String, PathBuf>>,
    pub startup_pdf: Mutex<Option<String>>,
}

impl AppState {
    pub fn new(data_dir: PathBuf) -> Result<Self, String> {
        Self::new_with_resource_dir(data_dir, None)
    }

    pub fn new_with_resource_dir(
        data_dir: PathBuf,
        resource_dir: Option<PathBuf>,
    ) -> Result<Self, String> {
        std::fs::create_dir_all(&data_dir).map_err(|e| format!("create data dir: {e}"))?;
        let db_path = data_dir.join("index.sqlite");
        let tantivy_dir = data_dir.join("tantivy");

        let db = IndexDb::open(&db_path).map_err(|e| format!("open db: {e}"))?;
        let search =
            TantivyBackend::open_in_dir(&tantivy_dir).map_err(|e| format!("open tantivy: {e}"))?;
        let settings = SettingsStore::open(Some(&data_dir));
        let pdf = PdfEngineHandle::start_with_resource_dir(64, resource_dir)
            .map_err(|e| format!("start pdfium: {e}"))?;

        Ok(Self {
            data_dir,
            pdf,
            db: Mutex::new(db),
            search: Mutex::new(search),
            settings: Mutex::new(settings),
            open_paths: Mutex::new(HashMap::new()),
            startup_pdf: Mutex::new(None),
        })
    }

    pub fn set_startup_pdf(&self, path: Option<String>) {
        if let Ok(mut slot) = self.startup_pdf.lock() {
            *slot = path;
        }
    }

    pub fn take_startup_pdf(&self) -> Option<String> {
        self.startup_pdf.lock().ok().and_then(|mut s| s.take())
    }

    pub fn from_env() -> Result<Self, String> {
        Self::from_env_with_resource_dir(None)
    }

    pub fn from_env_with_resource_dir(resource_dir: Option<PathBuf>) -> Result<Self, String> {
        let dir = resolve_data_dir().map_err(|e| format!("resolve data dir: {e}"))?;
        Self::new_with_resource_dir(dir, resource_dir)
    }

    fn crdt_dir(&self) -> PathBuf {
        self.data_dir.join("crdt")
    }

    fn ensure_pdf_open(&self, doc_hash: &str) -> Result<PathBuf, String> {
        if let Some(p) = self
            .open_paths
            .lock()
            .map_err(|e| e.to_string())?
            .get(doc_hash)
            .cloned()
        {
            return Ok(p);
        }
        let db = self.db.lock().map_err(|e| e.to_string())?;
        let meta = db
            .get_document(&DocHash(doc_hash.to_string()))
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("document not found: {doc_hash}"))?;
        let path = PathBuf::from(&meta.file_path);
        drop(db);
        self.pdf
            .open_document(doc_hash, &path)
            .map_err(|e| e.to_string())?;
        self.open_paths
            .lock()
            .map_err(|e| e.to_string())?
            .insert(doc_hash.to_string(), path.clone());
        Ok(path)
    }

    pub fn open_pdf(&self, path: &Path) -> Result<DocumentSummaryDto, String> {
        let doc_hash = hash_pdf_readonly(path).map_err(|e| format!("hash pdf: {e}"))?;
        let hash_str = doc_hash.as_str().to_string();
        let file_size_bytes = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        let info = self
            .pdf
            .open_document(&hash_str, path)
            .map_err(|e| format!("open pdf: {e}"))?;

        let title = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled")
            .to_string();
        let authors: Vec<String> = Vec::new();

        let meta = DocumentMeta {
            doc_hash: doc_hash.clone(),
            title: title.clone(),
            file_path: path.to_string_lossy().to_string(),
            page_count: info.page_count,
            file_size_bytes,
            added_at_ms: now_ms(),
            last_opened_at_ms: Some(now_ms()),
        };

        let mut bad_cmap_pages = 0u32;
        let mut docs_to_index = Vec::new();
        {
            let db = self.db.lock().map_err(|e| e.to_string())?;
            db.upsert_document(&meta).map_err(|e| e.to_string())?;

            for page_idx in 0..info.page_count {
                if let Ok(metrics) = self.pdf.probe_page(&hash_str, page_idx) {
                    db.upsert_page_route(&doc_hash, &metrics)
                        .map_err(|e| e.to_string())?;
                    if matches!(
                        metrics.route_class,
                        PageRouteClass::BadCMap | PageRouteClass::ScannedImage
                    ) {
                        bad_cmap_pages += 1;
                        continue;
                    }
                    if let Ok(layout) = self.pdf.extract_text_layout(&hash_str, page_idx) {
                        let body: String = layout.chars.iter().map(|c| c.ch).collect();
                        if !body.trim().is_empty() {
                            docs_to_index.push(IndexDocument {
                                doc_hash: doc_hash.clone(),
                                title: title.clone(),
                                authors: authors.join(", "),
                                year: 0,
                                page: u64::from(page_idx),
                                kind: IndexKind::Text,
                                body,
                            });
                        }
                    }
                }
            }
        }

        if !docs_to_index.is_empty() {
            let search = self.search.lock().map_err(|e| e.to_string())?;
            let mut writer = search
                .writer()
                .map_err(|e| format!("open tantivy writer: {e}"))?;
            for d in &docs_to_index {
                let _ = search.add_document(&mut writer, d);
            }
            writer.commit().map_err(|e| format!("commit tantivy: {e}"))?;
        }

        self.open_paths
            .lock()
            .map_err(|e| e.to_string())?
            .insert(hash_str.clone(), path.to_path_buf());

        let route_summary = if bad_cmap_pages > 0 {
            format!("{bad_cmap_pages}p Bad CMap → Visual")
        } else {
            "Clean Native".to_string()
        };

        Ok(DocumentSummaryDto {
            doc_hash: hash_str,
            short_hash: doc_hash.short(),
            title,
            authors,
            year: None,
            page_count: info.page_count,
            notes_count: 0,
            highlights_count: 0,
            formulas_count: 0,
            pins_count: 0,
            bad_cmap_pages,
            doi: None,
            citekey: None,
            file_path: meta.file_path,
            route_summary,
        })
    }

    pub fn get_doc_info(&self, doc_hash: &str) -> Result<velix_pdf::DocumentInfo, String> {
        let path = self.ensure_pdf_open(doc_hash)?;
        self.pdf
            .open_document(doc_hash, &path)
            .map_err(|e| format!("get_doc_info: {e}"))
    }

    pub fn render_tile_bytes(
        &self,
        doc_hash: &str,
        page_index: u32,
        width: u32,
        height: u32,
        auto_crop: Option<bool>,
    ) -> Result<Vec<u8>, String> {
        let _ = self.ensure_pdf_open(doc_hash)?;
        let w = width.clamp(1, 2048);
        let h = height.clamp(1, 2048);
        let crop_rect = if auto_crop.unwrap_or(false) {
            let probe = self
                .pdf
                .render_tile(doc_hash, page_index, 128, 128, None, RequestPriority::ViewportPreview)
                .ok();
            probe.map(|p| velix_pdf::compute_auto_crop_box(&p.rgba, p.width, p.height))
        } else {
            None
        };
        let tile = self
            .pdf
            .render_tile(
                doc_hash,
                page_index,
                w,
                h,
                crop_rect,
                RequestPriority::ViewportTile,
            )
            .map_err(|e| format!("render tile: {e}"))?;
        let elapsed_us = (tile.elapsed_ms * 1000.0).min(u32::MAX as f64) as u32;
        Ok(encode_tile_frame(tile.width, tile.height, elapsed_us, &tile.rgba))
    }

    pub fn render_region_preview(
        &self,
        doc_hash: &str,
        page_index: u32,
        rect: NormalizedRect,
        max_dim: u32,
    ) -> Result<Vec<u8>, String> {
        let _ = self.ensure_pdf_open(doc_hash)?;
        self.pdf
            .render_region_png(doc_hash, page_index, rect, max_dim.clamp(64, 2048))
            .map_err(|e| format!("render region png: {e}"))
    }

    pub fn extract_region_markdown(
        &self,
        doc_hash: &str,
        page_index: u32,
        rect: NormalizedRect,
    ) -> Result<velix_core::ExtractionResult, String> {
        let _ = self.ensure_pdf_open(doc_hash)?;
        let layout = self
            .pdf
            .extract_text_layout(doc_hash, page_index)
            .map_err(|e| format!("extract layout: {e}"))?;
        let extractor = NativeExtractor::new();
        let dh = DocHash(doc_hash.to_string());
        Ok(extractor.extract_from_chars(&dh, page_index, Some(rect), &layout.chars))
    }

    pub fn list_annotations(&self, doc_hash: &str) -> Result<Vec<AnnotationRecord>, String> {
        let store = AnnotationStore::open(Some(&self.crdt_dir()), DocHash(doc_hash.to_string()))
            .map_err(|e| e.to_string())?;
        store.list_annotations().map_err(|e| e.to_string())
    }

    pub fn upsert_annotation(
        &self,
        record: AnnotationRecord,
    ) -> Result<AnnotationRecord, String> {
        let doc_hash = record.doc_hash.clone();
        let store = AnnotationStore::open(Some(&self.crdt_dir()), doc_hash.clone())
            .map_err(|e| e.to_string())?;
        store.upsert_annotation(&record).map_err(|e| e.to_string())?;
        store.save().map_err(|e| e.to_string())?;

        let db = self.db.lock().map_err(|e| e.to_string())?;
        db.project_annotation(&record)
            .map_err(|e| e.to_string())?;
        let doc_meta = db.get_document(&doc_hash).map_err(|e| e.to_string())?;
        drop(db);

        let body = format!(
            "{} {}",
            record.quote.as_deref().unwrap_or_default(),
            record.note.as_deref().unwrap_or_default()
        );
        if !body.trim().is_empty() {
            let search = self.search.lock().map_err(|e| e.to_string())?;
            let mut writer = search
                .writer()
                .map_err(|e| format!("open tantivy writer: {e}"))?;
            let _ = search.add_document(
                &mut writer,
                &IndexDocument {
                    doc_hash,
                    title: doc_meta
                        .as_ref()
                        .map(|m| m.title.clone())
                        .unwrap_or_default(),
                    authors: String::new(),
                    year: 0,
                    page: u64::from(record.page_index),
                    kind: IndexKind::Note,
                    body,
                },
            );
            writer.commit().map_err(|e| e.to_string())?;
        }
        Ok(record)
    }

    pub fn delete_annotation(&self, doc_hash: &str, id: &str) -> Result<String, String> {
        let store = AnnotationStore::open(Some(&self.crdt_dir()), DocHash(doc_hash.to_string()))
            .map_err(|e| e.to_string())?;
        store.delete_annotation(id).map_err(|e| e.to_string())?;
        store.save().map_err(|e| e.to_string())?;
        let db = self.db.lock().map_err(|e| e.to_string())?;
        db.delete_annotation_projection(id)
            .map_err(|e| e.to_string())?;
        Ok(id.to_string())
    }

    pub fn list_pins(&self, doc_hash: &str) -> Result<Vec<PinRecord>, String> {
        let store = AnnotationStore::open(Some(&self.crdt_dir()), DocHash(doc_hash.to_string()))
            .map_err(|e| e.to_string())?;
        store.list_pins().map_err(|e| e.to_string())
    }

    pub fn upsert_pin(&self, pin: PinRecord) -> Result<PinRecord, String> {
        let store = AnnotationStore::open(Some(&self.crdt_dir()), pin.doc_hash.clone())
            .map_err(|e| e.to_string())?;
        store.upsert_pin(&pin).map_err(|e| e.to_string())?;
        store.save().map_err(|e| e.to_string())?;
        Ok(pin)
    }

    pub fn delete_pin(&self, doc_hash: &str, id: &str) -> Result<String, String> {
        let store = AnnotationStore::open(Some(&self.crdt_dir()), DocHash(doc_hash.to_string()))
            .map_err(|e| e.to_string())?;
        store.delete_pin(id).map_err(|e| e.to_string())?;
        store.save().map_err(|e| e.to_string())?;
        Ok(id.to_string())
    }

    pub fn export_obsidian_markdown(&self, doc_hash: &str) -> Result<String, String> {
        let dh = DocHash(doc_hash.to_string());
        let db = self.db.lock().map_err(|e| e.to_string())?;
        let meta = db
            .get_document(&dh)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("document not found: {doc_hash}"))?;
        drop(db);

        let annotations = self.list_annotations(doc_hash)?;
        let export_meta = ExportMetadata {
            title: meta.title,
            authors: Vec::new(),
            year: None,
            citekey: dh.short(),
            doi: None,
            doc_hash: dh,
        };
        Ok(render_obsidian_markdown(&export_meta, &annotations))
    }

    pub fn search_library(
        &self,
        query: &str,
        notes_only: bool,
    ) -> Result<DetailedSearchResponse, String> {
        let effective_query = if notes_only && !query.contains("notes:only") {
            format!("notes:only {query}")
        } else {
            query.to_string()
        };
        let q = SearchQuery {
            query: effective_query,
            doc_hash: None,
            limit: 50,
            offset: 0,
        };
        let search = self.search.lock().map_err(|e| e.to_string())?;
        search.search_detailed(&q).map_err(|e| e.to_string())
    }

    pub fn list_vault_docs(&self) -> Result<Vec<DocumentSummaryDto>, String> {
        let db = self.db.lock().map_err(|e| e.to_string())?;
        let docs = db.list_documents().map_err(|e| e.to_string())?;
        let mut out = Vec::with_capacity(docs.len());
        for d in docs {
            let bad = db.count_bad_cmap_pages(&d.doc_hash).unwrap_or(0);
            let notes = db.count_annotations_for_doc(&d.doc_hash).unwrap_or(0);
            let route_summary = if bad > 0 {
                format!("{bad}p Bad CMap → Visual")
            } else {
                "Clean Native".to_string()
            };
            out.push(DocumentSummaryDto {
                short_hash: d.doc_hash.short(),
                doc_hash: d.doc_hash.as_str().to_string(),
                title: d.title,
                authors: Vec::new(),
                year: None,
                page_count: d.page_count,
                notes_count: notes,
                highlights_count: notes,
                formulas_count: 0,
                pins_count: 0,
                bad_cmap_pages: bad,
                doi: None,
                citekey: None,
                file_path: d.file_path,
                route_summary,
            });
        }
        Ok(out)
    }

    pub fn list_watched_folders(&self) -> Result<Vec<WatchedFolderDto>, String> {
        let db = self.db.lock().map_err(|e| e.to_string())?;
        let rows = db.list_watched_folders().map_err(|e| e.to_string())?;
        let docs = db.list_documents().unwrap_or_default();
        Ok(rows
            .into_iter()
            .map(|(path, read_only)| {
                let doc_count = docs
                    .iter()
                    .filter(|d| d.file_path.starts_with(&path))
                    .count() as u32;
                WatchedFolderDto {
                    path,
                    doc_count,
                    read_only,
                }
            })
            .collect())
    }

    pub fn add_watched_folder(
        &self,
        path: &str,
        read_only: bool,
    ) -> Result<WatchedFolderDto, String> {
        {
            let db = self.db.lock().map_err(|e| e.to_string())?;
            db.add_watched_folder(path, read_only, now_ms())
                .map_err(|e| e.to_string())?;
        }
        let mut doc_count = 0u32;
        let dir = Path::new(path);
        if dir.is_dir() {
            if let Ok(entries) = std::fs::read_dir(dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
                        && self.open_pdf(&p).is_ok()
                    {
                        doc_count += 1;
                    }
                }
            }
        }
        Ok(WatchedFolderDto {
            path: path.to_string(),
            doc_count,
            read_only,
        })
    }

    pub fn remove_watched_folder(&self, path: &str) -> Result<String, String> {
        let db = self.db.lock().map_err(|e| e.to_string())?;
        db.remove_watched_folder(path).map_err(|e| e.to_string())?;
        Ok(path.to_string())
    }

    pub fn list_model_packs(&self) -> Vec<ModelPackEntry> {
        ModelPackManager::manifest()
    }

    pub fn get_settings(&self) -> Result<AppSettings, String> {
        let store = self.settings.lock().map_err(|e| e.to_string())?;
        store.load().map_err(|e| e.to_string())
    }

    pub fn save_settings(&self, settings: AppSettings) -> Result<(), String> {
        let store = self.settings.lock().map_err(|e| e.to_string())?;
        store.save(&settings).map_err(|e| e.to_string())
    }

    pub fn parse_deep_link(&self, uri: &str) -> Result<DeepLink, String> {
        DeepLink::parse(uri).map_err(|e| e.to_string())
    }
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
