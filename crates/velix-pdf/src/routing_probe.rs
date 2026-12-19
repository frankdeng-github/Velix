use serde::{Deserialize, Serialize};
use std::time::Instant;
use velix_core::types::{PageProbeMetrics, PageRouteClass};

/// Raw character/image metrics collected from a single PDF page.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RawPageMetrics {
    pub page_index: u32,
    /// Number of visible characters (not Tr=3, alpha > 0, size >= 1pt, inside CropBox).
    pub visible_chars: u32,
    /// Number of hidden characters (Tr=3 invisible text, alpha==0, <1pt, or outside CropBox).
    pub hidden_chars: u32,
    /// Number of U+FFFD replacement characters among visible characters.
    pub replacement_chars: u32,
    /// Number of Private Use Area characters (U+E000..=U+F8FF) among visible characters.
    pub pua_chars: u32,
    /// Fraction of page area covered by images `[0.0, 1.0]`.
    pub image_coverage: f32,
    /// Whether the page contains vector/formula density suggesting hybrid enhancement.
    pub has_dense_math_or_tables: bool,
}

impl RawPageMetrics {
    pub fn total_chars(&self) -> u32 {
        self.visible_chars.saturating_add(self.hidden_chars)
    }

    pub fn replacement_ratio(&self) -> f32 {
        if self.visible_chars == 0 {
            return 0.0;
        }
        self.replacement_chars as f32 / self.visible_chars as f32
    }

    pub fn pua_ratio(&self) -> f32 {
        if self.visible_chars == 0 {
            return 0.0;
        }
        self.pua_chars as f32 / self.visible_chars as f32
    }

    pub fn invalid_char_ratio(&self) -> f32 {
        if self.visible_chars == 0 {
            return 0.0;
        }
        (self.replacement_chars.saturating_add(self.pua_chars)) as f32 / self.visible_chars as f32
    }
}

/// Pure, deterministic classifier for PDF page routing.
///
/// Rules:
/// - `ScannedImage`: very low visible text (`< 20` chars) with high image coverage (`>= 0.55`),
///   or zero visible chars and image coverage `>= 0.20`, or predominantly hidden OCR text layer
///   where `hidden_chars > visible_chars * 2` and `image_coverage >= 0.45`.
/// - `BadCMap`: visible replacement char `\u{FFFD}` ratio `> 2%`, OR PUA (`U+E000..=U+F8FF`)
///   ratio `> 5%`.
/// - `HybridEnhanced`: dense math/table layout or moderate image coverage (`0.25..0.55`) with
///   usable native text.
/// - `CleanNative`: healthy native text layer.
pub fn classify_page_metrics(m: &RawPageMetrics) -> PageRouteClass {
    let r_img = m.image_coverage.clamp(0.0, 1.0);
    let n_vis = m.visible_chars;
    let n_hid = m.hidden_chars;

    // 1. Check ScannedImage first when visible text is absent/minimal or hidden layer dominates.
    if (n_vis == 0 && r_img >= 0.20)
        || (n_vis < 20 && r_img >= 0.55)
        || (r_img >= 0.45 && n_hid > n_vis.saturating_mul(2) && n_hid >= 20)
    {
        return PageRouteClass::ScannedImage;
    }

    // 2. Check BadCMap using visible char ratios.
    if n_vis > 0 && (m.replacement_ratio() > 0.02 || m.pua_ratio() > 0.05) {
        return PageRouteClass::BadCMap;
    }

    // 3. Check HybridEnhanced for dense math/tables or substantial embedded figures.
    if m.has_dense_math_or_tables || (r_img >= 0.25 && n_vis >= 20) {
        return PageRouteClass::HybridEnhanced;
    }

    PageRouteClass::CleanNative
}

/// Fast (< 2ms/page target) routing probe that inspects page text metrics and returns
/// a `PageProbeMetrics` record for SQLite persistence and extraction routing.
#[derive(Debug, Default, Clone)]
pub struct HybridRoutingProbe;

impl HybridRoutingProbe {
    pub fn new() -> Self {
        Self
    }

    /// Analyze a slice of extracted character codepoints and metadata into `RawPageMetrics`.
    pub fn measure_chars(
        page_index: u32,
        chars: impl IntoIterator<Item = (char, bool)>,
        image_coverage: f32,
        has_dense_math_or_tables: bool,
    ) -> RawPageMetrics {
        let mut visible_chars = 0u32;
        let mut hidden_chars = 0u32;
        let mut replacement_chars = 0u32;
        let mut pua_chars = 0u32;

        for (ch, is_hidden) in chars {
            if ch.is_whitespace() {
                continue;
            }
            if is_hidden {
                hidden_chars = hidden_chars.saturating_add(1);
                continue;
            }
            visible_chars = visible_chars.saturating_add(1);
            if ch == '\u{FFFD}' {
                replacement_chars = replacement_chars.saturating_add(1);
            } else if ('\u{E000}'..='\u{F8FF}').contains(&ch) {
                pua_chars = pua_chars.saturating_add(1);
            }
        }

        RawPageMetrics {
            page_index,
            visible_chars,
            hidden_chars,
            replacement_chars,
            pua_chars,
            image_coverage,
            has_dense_math_or_tables,
        }
    }

    /// Classify raw metrics and return both `PageProbeMetrics` and elapsed microseconds.
    pub fn probe_raw(&self, raw: &RawPageMetrics) -> (PageProbeMetrics, u64) {
        let start = Instant::now();
        let route_class = classify_page_metrics(raw);
        let metrics = PageProbeMetrics {
            page_index: raw.page_index,
            char_count: raw.visible_chars,
            image_coverage: raw.image_coverage.clamp(0.0, 1.0),
            invalid_char_ratio: raw.invalid_char_ratio(),
            route_class,
        };
        let elapsed_us = start.elapsed().as_micros() as u64;
        (metrics, elapsed_us)
    }
}
