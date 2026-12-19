use serde::{Deserialize, Serialize};
use velix_core::types::NormalizedRect;

/// Semantic role hint for a layout block used by XY-Cut++.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BlockKind {
    Paragraph,
    Title,
    Figure,
    Table,
    HeaderFooter,
}

/// A positioned text/layout block in normalized page coordinates `[0.0, 1.0]`
/// where `(0, 0)` is top-left and `(1, 1)` is bottom-right.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LayoutBlock {
    pub id: usize,
    pub rect: NormalizedRect,
    pub text: String,
    pub kind: BlockKind,
}

impl LayoutBlock {
    pub fn left(&self) -> f32 {
        self.rect.x
    }
    pub fn right(&self) -> f32 {
        self.rect.x + self.rect.width
    }
    pub fn top(&self) -> f32 {
        self.rect.y
    }
    pub fn bottom(&self) -> f32 {
        self.rect.y + self.rect.height
    }
    pub fn width(&self) -> f32 {
        self.rect.width
    }
    pub fn height(&self) -> f32 {
        self.rect.height
    }
}

/// Configuration for the pure Rust XY-Cut++ engine.
#[derive(Debug, Clone, PartialEq)]
pub struct XyCutConfig {
    /// Top margin fraction suppressed as header (default `0.065`).
    pub header_margin: f32,
    /// Bottom margin fraction suppressed as footer (default `0.065`).
    pub footer_margin: f32,
    /// Cross-column element width multiplier vs median block width (default `1.3`).
    pub wide_element_ratio: f32,
    /// Minimum horizontal gap fraction to trigger a vertical (column) split.
    pub min_x_gap: f32,
    /// Minimum vertical gap fraction to trigger a horizontal (band) split.
    pub min_y_gap: f32,
}

impl Default for XyCutConfig {
    fn default() -> Self {
        Self {
            header_margin: 0.065,
            footer_margin: 0.065,
            wide_element_ratio: 1.3,
            min_x_gap: 0.02,
            min_y_gap: 0.015,
        }
    }
}

/// Runs the XY-Cut++ pipeline:
/// 1. Suppress running headers and footers outside content margins.
/// 2. Pre-Mask cross-column wide elements (`width > 1.3 * median_width` spanning >=2 peers),
///    titles, figures, and tables.
/// 3. MGS (Multi-Granularity Splitting): recursive density-driven X/Y projection cuts
///    supporting 2-column and 3-column academic pages.
/// 4. CMM (Cross-Modal Matching): re-insert masked blocks near the anchor block using
///    IoU-weighted edge distance and vertical reading order.
pub fn order_blocks_xycut(blocks: &[LayoutBlock], config: &XyCutConfig) -> Vec<LayoutBlock> {
    if blocks.is_empty() {
        return Vec::new();
    }

    // Step 1: Header/footer suppression.
    let active: Vec<LayoutBlock> = blocks
        .iter()
        .filter(|b| !is_header_or_footer(b, config))
        .cloned()
        .collect();

    if active.is_empty() {
        return Vec::new();
    }

    // Step 2: Pre-Mask wide elements / titles / figures / tables.
    let median_w = compute_median_width(&active);
    let mut masked: Vec<LayoutBlock> = Vec::new();
    let mut body: Vec<LayoutBlock> = Vec::new();

    for b in &active {
        let is_explicit_mask = matches!(b.kind, BlockKind::Title | BlockKind::Figure | BlockKind::Table);
        let is_wide = median_w > 0.0 && b.width() > config.wide_element_ratio * median_w;
        let spans_peers = is_wide && count_spanned_peers(b, &active) >= 2;
        if is_explicit_mask || spans_peers {
            masked.push(b.clone());
        } else {
            body.push(b.clone());
        }
    }

    // Step 3: MGS recursive X/Y projection split on body blocks.
    let mut ordered = Vec::with_capacity(active.len());
    if !body.is_empty() {
        let mut body_refs: Vec<&LayoutBlock> = body.iter().collect();
        mgs_split(&mut body_refs, config, &mut ordered);
    }

    // Step 4: CMM re-insertion of masked blocks by IoU-weighted edge distance / vertical band.
    masked.sort_by(|a, b| a.top().total_cmp(&b.top()).then(a.left().total_cmp(&b.left())));
    for m in masked {
        let insert_idx = find_insertion_index(&ordered, &m);
        ordered.insert(insert_idx, m);
    }

    ordered
}

/// Convenience helper returning ordered, de-hyphenated text joined by blank lines.
pub fn blocks_to_reading_order_text(blocks: &[LayoutBlock], config: &XyCutConfig) -> String {
    order_blocks_xycut(blocks, config)
        .into_iter()
        .map(|b| dehyphenate(&b.text))
        .filter(|s| !s.trim().is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

/// Smart de-hyphenation: joins `word-\nnext` -> `wordnext` while preserving real
/// hyphenated compounds like `state-of-the-art` or list bullets `- item`.
pub fn dehyphenate(input: &str) -> String {
    let lines: Vec<&str> = input.lines().collect();
    if lines.len() <= 1 {
        return input.trim().to_string();
    }

    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < lines.len() {
        let cur = lines[i].trim_end();
        if i + 1 < lines.len() {
            let next = lines[i + 1].trim_start();
            if should_join_hyphen(cur, next) {
                let prefix = &cur[..cur.len() - 1];
                out.push_str(prefix);
                out.push_str(next);
                i += 2;
                // Continue chaining if the joined line also ends with a soft hyphen break.
                while i < lines.len() {
                    let next_line = lines[i].trim_start();
                    let cur_trimmed = out.trim_end();
                    if should_join_hyphen(cur_trimmed, next_line) {
                        out.pop();
                        out.push_str(next_line);
                        i += 1;
                    } else {
                        out.push('\n');
                        break;
                    }
                }
                continue;
            }
        }
        out.push_str(cur);
        if i + 1 < lines.len() {
            out.push(' ');
        }
        i += 1;
    }

    // Collapse duplicate spaces without destroying newlines.
    out.split('\n')
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string()
}

fn should_join_hyphen(cur: &str, next: &str) -> bool {
    if !cur.ends_with('-') || cur.len() < 2 {
        return false;
    }
    let before_hyphen = cur[..cur.len() - 1].chars().next_back();
    let after_newline = next.chars().next();
    matches!(
        (before_hyphen, after_newline),
        (Some(a), Some(b)) if a.is_ascii_alphabetic() && b.is_ascii_lowercase()
    )
}

fn is_header_or_footer(b: &LayoutBlock, config: &XyCutConfig) -> bool {
    if b.kind == BlockKind::HeaderFooter {
        return true;
    }
    if b.bottom() <= config.header_margin && b.height() <= config.header_margin {
        return true;
    }
    if b.top() >= 1.0 - config.footer_margin && b.height() <= config.footer_margin {
        return true;
    }
    false
}

fn compute_median_width(blocks: &[LayoutBlock]) -> f32 {
    let mut widths: Vec<f32> = blocks.iter().map(|b| b.width()).collect();
    widths.sort_by(|a, b| a.total_cmp(b));
    let mid = widths.len() / 2;
    if widths.len() % 2 == 1 {
        widths[mid]
    } else {
        (widths[mid - 1] + widths[mid]) * 0.5
    }
}

fn count_spanned_peers(candidate: &LayoutBlock, all: &[LayoutBlock]) -> usize {
    let mut peers: Vec<&LayoutBlock> = all
        .iter()
        .filter(|other| {
            other.id != candidate.id
                && other.width() < candidate.width() * 0.85
                && other.left() >= candidate.left() - 0.02
                && other.right() <= candidate.right() + 0.02
        })
        .collect();

    if peers.len() < 2 {
        return peers.len();
    }

    // Count distinct horizontal lanes (columns) among peers.
    peers.sort_by(|a, b| a.left().total_cmp(&b.left()));
    let mut lanes = 1usize;
    let mut lane_right = peers[0].right();
    for p in peers.iter().skip(1) {
        if p.left() > lane_right + 0.01 {
            lanes += 1;
            lane_right = p.right();
        } else {
            lane_right = lane_right.max(p.right());
        }
    }
    lanes
}

/// Recursive Multi-Granularity Splitting (X/Y projection cuts).
fn mgs_split(blocks: &mut [&LayoutBlock], config: &XyCutConfig, out: &mut Vec<LayoutBlock>) {
    if blocks.len() <= 1 {
        if let Some(b) = blocks.first() {
            out.push((*b).clone());
        }
        return;
    }

    // Prefer vertical (X) column cuts when wide non-overlapping columns exist so that
    // multi-column pages read strictly top-to-bottom within each column.
    if let Some(split_x) = find_best_x_cut(blocks, config.min_x_gap) {
        let mut left: Vec<&LayoutBlock> = Vec::new();
        let mut right: Vec<&LayoutBlock> = Vec::new();
        for b in blocks.iter().copied() {
            let center_x = b.left() + b.width() * 0.5;
            if center_x < split_x {
                left.push(b);
            } else {
                right.push(b);
            }
        }
        if !left.is_empty() && !right.is_empty() {
            mgs_split(&mut left, config, out);
            mgs_split(&mut right, config, out);
            return;
        }
    }

    // Otherwise try a horizontal (Y) projection cut.
    if let Some(split_y) = find_best_y_cut(blocks, config.min_y_gap) {
        let mut top: Vec<&LayoutBlock> = Vec::new();
        let mut bottom: Vec<&LayoutBlock> = Vec::new();
        for b in blocks.iter().copied() {
            let center_y = b.top() + b.height() * 0.5;
            if center_y < split_y {
                top.push(b);
            } else {
                bottom.push(b);
            }
        }
        if !top.is_empty() && !bottom.is_empty() {
            mgs_split(&mut top, config, out);
            mgs_split(&mut bottom, config, out);
            return;
        }
    }

    // Leaf: sort top-to-bottom, then left-to-right.
    blocks.sort_by(|a, b| a.top().total_cmp(&b.top()).then(a.left().total_cmp(&b.left())));
    for b in blocks.iter() {
        out.push((*b).clone());
    }
}

fn find_best_x_cut(blocks: &[&LayoutBlock], min_gap: f32) -> Option<f32> {
    let mut intervals: Vec<(f32, f32)> = blocks.iter().map(|b| (b.left(), b.right())).collect();
    intervals.sort_by(|a, b| a.0.total_cmp(&b.0));

    let mut cur_end = intervals[0].1;
    let mut first_gap: Option<f32> = None;
    let mut best_gap = min_gap;

    for &(start, end) in intervals.iter().skip(1) {
        let gap = start - cur_end;
        if gap >= min_gap && gap >= best_gap * 0.8 {
            // Take the leftmost clear column gap to split 3-col pages left-to-right cleanly.
            if first_gap.is_none() || gap > best_gap * 1.5 {
                best_gap = gap;
                first_gap = Some(cur_end + gap * 0.5);
            }
        }
        if end > cur_end {
            cur_end = end;
        }
    }
    first_gap
}

fn find_best_y_cut(blocks: &[&LayoutBlock], min_gap: f32) -> Option<f32> {
    let mut intervals: Vec<(f32, f32)> = blocks.iter().map(|b| (b.top(), b.bottom())).collect();
    intervals.sort_by(|a, b| a.0.total_cmp(&b.0));

    let mut cur_end = intervals[0].1;
    let mut best_gap = min_gap;
    let mut best_cut: Option<f32> = None;

    for &(start, end) in intervals.iter().skip(1) {
        let gap = start - cur_end;
        if gap >= best_gap {
            best_gap = gap;
            best_cut = Some(cur_end + gap * 0.5);
        }
        if end > cur_end {
            cur_end = end;
        }
    }
    best_cut
}

/// Horizontal IoU between two rectangles.
fn horizontal_iou(a: &NormalizedRect, b: &NormalizedRect) -> f32 {
    let inter_left = a.x.max(b.x);
    let inter_right = (a.x + a.width).min(b.x + b.width);
    let inter = (inter_right - inter_left).max(0.0);
    let union = (a.width + b.width - inter).max(1e-6);
    inter / union
}

/// CMM re-insertion: place a masked block right before the first body block that starts
/// strictly below it, weighted by horizontal IoU edge distance.
fn find_insertion_index(ordered: &[LayoutBlock], masked: &LayoutBlock) -> usize {
    if ordered.is_empty() {
        return 0;
    }

    // Titles/abstracts sitting above all body blocks go at the front.
    let min_body_top = ordered.iter().map(|b| b.top()).fold(f32::INFINITY, f32::min);
    if masked.bottom() <= min_body_top + 0.02 {
        return 0;
    }

    let mut best_idx = ordered.len();
    let mut best_score = f32::INFINITY;

    for (i, b) in ordered.iter().enumerate() {
        let vertical_dist = (b.top() - masked.bottom()).abs();
        let iou_weight = 1.0 - (horizontal_iou(&masked.rect, &b.rect) * 0.5);
        let score = vertical_dist * iou_weight;
        if b.top() >= masked.top() - 0.01 && score < best_score {
            best_score = score;
            best_idx = i;
        }
    }

    best_idx
}
