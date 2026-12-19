use serde::{Deserialize, Serialize};
use std::fmt;

/// BLAKE3 hex digest identifying a document.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct DocHash(pub String);

impl DocHash {
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Short display string formatted as `b3:<first6>`.
    pub fn short(&self) -> String {
        let end = self.0.len().min(6);
        format!("b3:{}", &self.0[..end])
    }
}

impl fmt::Display for DocHash {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Normalized rectangle in page coordinates `[0.0, 1.0]`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct NormalizedRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

impl NormalizedRect {
    pub fn new(x: f32, y: f32, width: f32, height: f32) -> Self {
        Self {
            x,
            y,
            width,
            height,
        }
    }
}

/// Routing classification for a PDF page based on probe metrics.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PageRouteClass {
    CleanNative,
    HybridEnhanced,
    BadCMap,
    ScannedImage,
}

/// Metrics collected when probing a single PDF page.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageProbeMetrics {
    pub page_index: u32,
    pub char_count: u32,
    pub image_coverage: f32,
    pub invalid_char_ratio: f32,
    pub route_class: PageRouteClass,
}

/// Tier used to produce an extraction result.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExtractionTier {
    Native,
    ByokVision,
    LocalVlm,
}

/// Semantic kind of extracted content.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExtractionKind {
    Text,
    Formula,
    Table,
    Figure,
}

/// Result of extracting content from a page or region.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExtractionResult {
    pub doc_hash: DocHash,
    pub page_index: u32,
    pub rect: Option<NormalizedRect>,
    pub tier: ExtractionTier,
    pub kind: ExtractionKind,
    pub content: String,
    pub confidence: Option<f32>,
}

/// Kind of annotation stored on a document.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnnotationKind {
    Highlight,
    Note,
    FormulaExtract,
    TableExtract,
    RegionPin,
}

/// Color palette for highlights.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HighlightColor {
    Ochre,
    Terracotta,
    Indigo,
    Eucalyptus,
}

/// Persisted annotation record.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AnnotationRecord {
    pub id: String,
    pub doc_hash: DocHash,
    pub page_index: u32,
    pub kind: AnnotationKind,
    pub color: Option<HighlightColor>,
    pub rects: Vec<NormalizedRect>,
    pub quote: Option<String>,
    pub note: Option<String>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

/// Pinned region reference for quick return or linking.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PinRecord {
    pub id: String,
    pub doc_hash: DocHash,
    pub page_index: u32,
    pub rect: NormalizedRect,
    pub label: String,
    pub created_at_ms: i64,
}

/// Document-level metadata indexed by Velix.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DocumentMeta {
    pub doc_hash: DocHash,
    pub title: String,
    pub file_path: String,
    pub page_count: u32,
    pub file_size_bytes: u64,
    pub added_at_ms: i64,
    pub last_opened_at_ms: Option<i64>,
}

/// Full-text search query.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SearchQuery {
    pub query: String,
    pub doc_hash: Option<DocHash>,
    pub limit: usize,
    pub offset: usize,
}

/// Individual search hit.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SearchHit {
    pub doc_hash: DocHash,
    pub page_index: u32,
    pub snippet: String,
    pub score: f32,
    pub rects: Vec<NormalizedRect>,
}

/// Search response envelope.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SearchResponse {
    pub total_hits: usize,
    pub hits: Vec<SearchHit>,
    pub elapsed_ms: u64,
}
