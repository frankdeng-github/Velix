//! Shared core contract, types, deep links, errors, and path helpers for Velix.

pub mod deeplink;
pub mod error;
pub mod types;

pub use deeplink::DeepLink;
pub use error::{resolve_data_dir, Result, VelixError};
pub use types::{
    AnnotationKind, AnnotationRecord, DocHash, DocumentMeta, ExtractionKind, ExtractionResult,
    ExtractionTier, HighlightColor, NormalizedRect, PageProbeMetrics, PageRouteClass, PinRecord,
    SearchHit, SearchQuery, SearchResponse,
};
