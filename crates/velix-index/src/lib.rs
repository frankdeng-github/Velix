//! SQLite WAL metadata store, Tantivy EN+CJK full-text search, watcher, and settings.

pub mod db;
pub mod search;
pub mod settings;
pub mod tokenizer;
pub mod watcher;

pub use db::{DbError, DbResult, IndexDb};
pub use search::{
    DetailedSearchHit, DetailedSearchResponse, HybridSearchBackend, IndexDocument, IndexKind,
    SearchError, SearchResult, TantivyBackend, VisualPatchIndex,
};
pub use settings::{AppSettings, SettingsStore};
pub use tokenizer::JiebaTokenizer;
pub use watcher::{scan_folder_incremental, FolderWatcher, ScanReport, WatchError, WatchResult};
