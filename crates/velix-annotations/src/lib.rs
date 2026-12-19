//! Read-only document hashing, Loro CRDT annotations, and Obsidian/BibTeX export.

pub mod crdt;
pub mod export;
pub mod hash;

pub use crdt::{AnnotationStore, AnnotationStoreError, StoreResult};
pub use export::{render_bibtex, render_obsidian_markdown, write_markdown_atomic, ExportMetadata};
pub use hash::hash_pdf_readonly;
