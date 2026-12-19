pub mod error;
pub mod extractor;
pub mod pdfium_actor;
pub mod routing_probe;
pub mod xycut;

pub use error::{PdfError, Result};
pub use extractor::{
    detect_repetition_loop, format_region_deeplink, ByokVisionConfig, ByokVisionExtractor,
    ModelPackEntry, ModelPackManager, NativeExtractor, VisionExtractionOutput, VisionProvider,
    VisualExtractor,
};
pub use pdfium_actor::{
    compute_auto_crop_box, encode_rgba_png, platform_pdfium_filename, resolve_pdfium_path,
    resolve_pdfium_path_with_hint, DocumentInfo, OutlineItem, PageChar, PageMeta, PageTextLayout,
    PdfEngineHandle, RenderedTile, RequestPriority,
};
pub use routing_probe::{classify_page_metrics, HybridRoutingProbe, RawPageMetrics};
pub use xycut::{blocks_to_reading_order_text, dehyphenate, order_blocks_xycut, BlockKind, LayoutBlock, XyCutConfig};
