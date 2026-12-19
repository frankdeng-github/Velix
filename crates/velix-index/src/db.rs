use rusqlite::{params, Connection, OptionalExtension};
use std::fs;
use std::path::Path;
use thiserror::Error;
use velix_core::{AnnotationRecord, DocHash, DocumentMeta, PageProbeMetrics, PageRouteClass};

#[derive(Debug, Error)]
pub enum DbError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
}

pub type DbResult<T> = std::result::Result<T, DbError>;

/// SQLite WAL metadata and projection database.
pub struct IndexDb {
    conn: Connection,
}

impl IndexDb {
    /// Opens or creates the SQLite database at `path` and runs idempotent migrations.
    pub fn open(path: &Path) -> DbResult<Self> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        let db = Self { conn };
        db.configure_and_migrate()?;
        Ok(db)
    }

    /// Opens an in-memory SQLite database (useful for tests).
    pub fn open_in_memory() -> DbResult<Self> {
        let conn = Connection::open_in_memory()?;
        let db = Self { conn };
        db.configure_and_migrate()?;
        Ok(db)
    }

    fn configure_and_migrate(&self) -> DbResult<()> {
        self.conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA synchronous=NORMAL;
             PRAGMA foreign_keys=ON;

             CREATE TABLE IF NOT EXISTS documents (
                 doc_hash TEXT PRIMARY KEY,
                 title TEXT NOT NULL,
                 file_path TEXT NOT NULL,
                 page_count INTEGER NOT NULL,
                 file_size_bytes INTEGER NOT NULL,
                 added_at_ms INTEGER NOT NULL,
                 last_opened_at_ms INTEGER
             );

             CREATE TABLE IF NOT EXISTS watched_folders (
                 path TEXT PRIMARY KEY,
                 read_only INTEGER NOT NULL DEFAULT 1,
                 added_at_ms INTEGER NOT NULL
             );

             CREATE TABLE IF NOT EXISTS page_routes (
                 doc_hash TEXT NOT NULL,
                 page_index INTEGER NOT NULL,
                 char_count INTEGER NOT NULL,
                 image_coverage REAL NOT NULL,
                 invalid_char_ratio REAL NOT NULL,
                 route_class TEXT NOT NULL,
                 PRIMARY KEY (doc_hash, page_index)
             );

             CREATE TABLE IF NOT EXISTS annotations_projection (
                 id TEXT PRIMARY KEY,
                 doc_hash TEXT NOT NULL,
                 page_index INTEGER NOT NULL,
                 kind TEXT NOT NULL,
                 quote TEXT,
                 note TEXT,
                 updated_at_ms INTEGER NOT NULL
             );",
        )?;
        Ok(())
    }

    /// Inserts or updates a document record.
    pub fn upsert_document(&self, meta: &DocumentMeta) -> DbResult<()> {
        self.conn.execute(
            "INSERT INTO documents (
                 doc_hash, title, file_path, page_count, file_size_bytes, added_at_ms, last_opened_at_ms
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(doc_hash) DO UPDATE SET
                 title = excluded.title,
                 file_path = excluded.file_path,
                 page_count = excluded.page_count,
                 file_size_bytes = excluded.file_size_bytes,
                 last_opened_at_ms = excluded.last_opened_at_ms",
            params![
                meta.doc_hash.as_str(),
                meta.title,
                meta.file_path,
                meta.page_count,
                meta.file_size_bytes as i64,
                meta.added_at_ms,
                meta.last_opened_at_ms,
            ],
        )?;
        Ok(())
    }

    /// Updates only `file_path` when a document is moved or renamed, preserving its hash & metadata.
    pub fn update_document_path(&self, doc_hash: &DocHash, new_path: &str) -> DbResult<usize> {
        let changed = self.conn.execute(
            "UPDATE documents SET file_path = ?1 WHERE doc_hash = ?2",
            params![new_path, doc_hash.as_str()],
        )?;
        Ok(changed)
    }

    pub fn get_document(&self, doc_hash: &DocHash) -> DbResult<Option<DocumentMeta>> {
        self.conn
            .query_row(
                "SELECT doc_hash, title, file_path, page_count, file_size_bytes, added_at_ms, last_opened_at_ms
                 FROM documents WHERE doc_hash = ?1",
                params![doc_hash.as_str()],
                |row| {
                    Ok(DocumentMeta {
                        doc_hash: DocHash(row.get(0)?),
                        title: row.get(1)?,
                        file_path: row.get(2)?,
                        page_count: row.get(3)?,
                        file_size_bytes: row.get::<_, i64>(4)? as u64,
                        added_at_ms: row.get(5)?,
                        last_opened_at_ms: row.get(6)?,
                    })
                },
            )
            .optional()
            .map_err(Into::into)
    }

    pub fn list_documents(&self) -> DbResult<Vec<DocumentMeta>> {
        let mut stmt = self.conn.prepare(
            "SELECT doc_hash, title, file_path, page_count, file_size_bytes, added_at_ms, last_opened_at_ms
             FROM documents ORDER BY added_at_ms DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(DocumentMeta {
                doc_hash: DocHash(row.get(0)?),
                title: row.get(1)?,
                file_path: row.get(2)?,
                page_count: row.get(3)?,
                file_size_bytes: row.get::<_, i64>(4)? as u64,
                added_at_ms: row.get(5)?,
                last_opened_at_ms: row.get(6)?,
            })
        })?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    pub fn add_watched_folder(&self, path: &str, read_only: bool, added_at_ms: i64) -> DbResult<()> {
        self.conn.execute(
            "INSERT INTO watched_folders (path, read_only, added_at_ms)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(path) DO UPDATE SET read_only = excluded.read_only",
            params![path, read_only as i32, added_at_ms],
        )?;
        Ok(())
    }

    pub fn list_watched_folders(&self) -> DbResult<Vec<(String, bool)>> {
        let mut stmt = self
            .conn
            .prepare("SELECT path, read_only FROM watched_folders ORDER BY added_at_ms ASC")?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i32>(1)? != 0))
        })?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    pub fn remove_watched_folder(&self, path: &str) -> DbResult<usize> {
        let changed = self
            .conn
            .execute("DELETE FROM watched_folders WHERE path = ?1", params![path])?;
        Ok(changed)
    }

    pub fn delete_annotation_projection(&self, id: &str) -> DbResult<usize> {
        let changed = self
            .conn
            .execute("DELETE FROM annotations_projection WHERE id = ?1", params![id])?;
        Ok(changed)
    }

    pub fn count_bad_cmap_pages(&self, doc_hash: &DocHash) -> DbResult<u32> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM page_routes WHERE doc_hash = ?1 AND route_class = 'bad_cmap'",
            params![doc_hash.as_str()],
            |row| row.get(0),
        )?;
        Ok(count as u32)
    }

    pub fn count_annotations_for_doc(&self, doc_hash: &DocHash) -> DbResult<u32> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM annotations_projection WHERE doc_hash = ?1",
            params![doc_hash.as_str()],
            |row| row.get(0),
        )?;
        Ok(count as u32)
    }

    pub fn upsert_page_route(&self, doc_hash: &DocHash, metrics: &PageProbeMetrics) -> DbResult<()> {
        let route_str = route_class_to_str(metrics.route_class);
        self.conn.execute(
            "INSERT INTO page_routes (
                 doc_hash, page_index, char_count, image_coverage, invalid_char_ratio, route_class
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(doc_hash, page_index) DO UPDATE SET
                 char_count = excluded.char_count,
                 image_coverage = excluded.image_coverage,
                 invalid_char_ratio = excluded.invalid_char_ratio,
                 route_class = excluded.route_class",
            params![
                doc_hash.as_str(),
                metrics.page_index,
                metrics.char_count,
                metrics.image_coverage,
                metrics.invalid_char_ratio,
                route_str,
            ],
        )?;
        Ok(())
    }

    pub fn get_page_route(
        &self,
        doc_hash: &DocHash,
        page_index: u32,
    ) -> DbResult<Option<PageRouteClass>> {
        let val: Option<String> = self
            .conn
            .query_row(
                "SELECT route_class FROM page_routes WHERE doc_hash = ?1 AND page_index = ?2",
                params![doc_hash.as_str(), page_index],
                |row| row.get(0),
            )
            .optional()?;
        Ok(val.as_deref().and_then(str_to_route_class))
    }

    pub fn project_annotation(&self, rec: &AnnotationRecord) -> DbResult<()> {
        let kind_str = serde_json::to_string(&rec.kind)?
            .trim_matches('"')
            .to_string();
        self.conn.execute(
            "INSERT INTO annotations_projection (id, doc_hash, page_index, kind, quote, note, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
                 page_index = excluded.page_index,
                 kind = excluded.kind,
                 quote = excluded.quote,
                 note = excluded.note,
                 updated_at_ms = excluded.updated_at_ms",
            params![
                rec.id,
                rec.doc_hash.as_str(),
                rec.page_index,
                kind_str,
                rec.quote,
                rec.note,
                rec.updated_at_ms,
            ],
        )?;
        Ok(())
    }
}

fn route_class_to_str(rc: PageRouteClass) -> &'static str {
    match rc {
        PageRouteClass::CleanNative => "clean_native",
        PageRouteClass::HybridEnhanced => "hybrid_enhanced",
        PageRouteClass::BadCMap => "bad_cmap",
        PageRouteClass::ScannedImage => "scanned_image",
    }
}

fn str_to_route_class(s: &str) -> Option<PageRouteClass> {
    match s {
        "clean_native" => Some(PageRouteClass::CleanNative),
        "hybrid_enhanced" => Some(PageRouteClass::HybridEnhanced),
        "bad_cmap" => Some(PageRouteClass::BadCMap),
        "scanned_image" => Some(PageRouteClass::ScannedImage),
        _ => None,
    }
}
