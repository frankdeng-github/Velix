use thiserror::Error;

/// Error type for PDF rendering, routing, layout, and extraction operations.
#[derive(Debug, Error)]
pub enum PdfError {
    #[error("pdfium library not found (checked VELIX_PDFIUM_PATH and default resource paths)")]
    LibraryNotFound,

    #[error("failed to load pdfium library: {0}")]
    LibraryLoad(String),

    #[error("failed to resolve pdfium symbol '{0}': {1}")]
    SymbolLoad(String, String),

    #[error("failed to open PDF document '{path}': error code {code}")]
    OpenDocument { path: String, code: u64 },

    #[error("document not open: {0}")]
    DocumentNotOpen(String),

    #[error("page index out of bounds: {page} (page count: {count})")]
    PageOutOfBounds { page: u32, count: u32 },

    #[error("request cancelled (stale generation {0})")]
    Cancelled(u64),

    #[error("pdf engine actor stopped")]
    ActorStopped,

    #[error("png encoding error: {0}")]
    PngEncode(String),

    #[error("http error: {0}")]
    Http(String),

    #[error("extraction error: {0}")]
    Extraction(String),

    #[error("model pack error: {0}")]
    ModelPack(String),

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

pub type Result<T> = std::result::Result<T, PdfError>;
