use crate::db::{DbError, IndexDb};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver};
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;
use velix_annotations::hash_pdf_readonly;
use velix_core::DocumentMeta;

#[derive(Debug, Error)]
pub enum WatchError {
    #[error("Notify error: {0}")]
    Notify(#[from] notify::Error),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Database error: {0}")]
    Db(#[from] DbError),
}

pub type WatchResult<T> = std::result::Result<T, WatchError>;

/// Summary of an incremental folder scan.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct ScanReport {
    pub added: usize,
    pub moved_or_renamed: usize,
    pub unchanged: usize,
}

/// Recursively scans `root` for `.pdf` files (including read-only `Zotero/storage/`
/// layouts) and deduplicates by BLAKE3 hash.
///
/// Moving or renaming a PDF updates `file_path` in SQLite without duplicating
/// the document record or losing Loro annotations keyed by `doc_hash`.
pub fn scan_folder_incremental(db: &IndexDb, root: &Path) -> WatchResult<ScanReport> {
    let mut report = ScanReport::default();
    let mut pdfs = Vec::new();
    collect_pdfs(root, &mut pdfs)?;

    for path in pdfs {
        let doc_hash = hash_pdf_readonly(&path)?;
        let path_str = path.to_string_lossy().to_string();

        if let Some(existing) = db.get_document(&doc_hash)? {
            if existing.file_path != path_str {
                db.update_document_path(&doc_hash, &path_str)?;
                report.moved_or_renamed += 1;
            } else {
                report.unchanged += 1;
            }
        } else {
            let file_size_bytes = fs::metadata(&path)?.len();
            let title = path
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| doc_hash.short());
            let now_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            db.upsert_document(&DocumentMeta {
                doc_hash,
                title,
                file_path: path_str,
                page_count: 0,
                file_size_bytes,
                added_at_ms: now_ms,
                last_opened_at_ms: None,
            })?;
            report.added += 1;
        }
    }

    Ok(report)
}

fn collect_pdfs(dir: &Path, out: &mut Vec<PathBuf>) -> std::io::Result<()> {
    if !dir.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_dir() {
            collect_pdfs(&path, out)?;
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
        {
            out.push(path);
        }
    }
    Ok(())
}

/// Background filesystem watcher delivering raw PDF change events.
pub struct FolderWatcher {
    _watcher: RecommendedWatcher,
    rx: Receiver<notify::Result<Event>>,
}

impl FolderWatcher {
    pub fn watch(dir: &Path) -> WatchResult<Self> {
        let (tx, rx) = mpsc::channel();
        let mut watcher = notify::recommended_watcher(move |res| {
            let _ = tx.send(res);
        })?;
        watcher.watch(dir, RecursiveMode::Recursive)?;
        Ok(Self {
            _watcher: watcher,
            rx,
        })
    }

    pub fn try_recv(&self) -> Option<notify::Result<Event>> {
        self.rx.try_recv().ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn blake3_deduplication_survives_move_and_rename() {
        let dir = TempDir::new().unwrap();
        let db = IndexDb::open_in_memory().unwrap();

        let zotero_sub = dir.path().join("Zotero/storage/ABCD1234");
        fs::create_dir_all(&zotero_sub).unwrap();
        let original = zotero_sub.join("paper_v1.pdf");
        fs::write(&original, b"%PDF-1.7\nunique-paper-bytes\n%%EOF\n").unwrap();

        let r1 = scan_folder_incremental(&db, dir.path()).unwrap();
        assert_eq!(r1.added, 1);
        assert_eq!(db.list_documents().unwrap().len(), 1);
        let original_hash = db.list_documents().unwrap()[0].doc_hash.clone();

        // Move and rename the PDF
        let moved_dir = dir.path().join("archive");
        fs::create_dir_all(&moved_dir).unwrap();
        let moved = moved_dir.join("renamed_paper.pdf");
        fs::rename(&original, &moved).unwrap();

        let r2 = scan_folder_incremental(&db, dir.path()).unwrap();
        assert_eq!(r2.added, 0);
        assert_eq!(r2.moved_or_renamed, 1);

        let docs = db.list_documents().unwrap();
        assert_eq!(docs.len(), 1);
        assert_eq!(docs[0].doc_hash, original_hash);
        assert_eq!(docs[0].file_path, moved.to_string_lossy());
    }
}
