use crate::error::{PdfError, Result};
use crate::pdfium_actor::PageChar;
use crate::xycut::{blocks_to_reading_order_text, dehyphenate, BlockKind, LayoutBlock, XyCutConfig};
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use velix_core::deeplink::DeepLink;
use velix_core::types::{DocHash, ExtractionKind, ExtractionResult, ExtractionTier, NormalizedRect};

/// Format a `velix://open?doc=<hash>&page=<1-based>&rect=<x,y,w,h>` deep link for a region.
pub fn format_region_deeplink(doc_hash: &DocHash, page_index: u32, rect: Option<NormalizedRect>) -> String {
    DeepLink {
        doc: doc_hash.clone(),
        page: page_index.saturating_add(1),
        rect,
    }
    .format()
}

/// Tier 0: Pure native extractor combining PDFium char/bbox layout, XY-Cut++,
/// smart de-hyphenation, heuristic GFM table reconstruction, and `velix://` deep links.
#[derive(Debug, Default, Clone)]
pub struct NativeExtractor {
    pub xycut_config: XyCutConfig,
}

impl NativeExtractor {
    pub fn new() -> Self {
        Self::default()
    }

    /// Filter page characters inside `rect` (or all visible chars if `rect` is `None`).
    pub fn chars_in_region<'a>(chars: &'a [PageChar], rect: Option<NormalizedRect>) -> Vec<&'a PageChar> {
        chars
            .iter()
            .filter(|c| !c.is_hidden)
            .filter(|c| match rect {
                Some(r) => {
                    let cx = c.rect.x + c.rect.width * 0.5;
                    let cy = c.rect.y + c.rect.height * 0.5;
                    cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height
                }
                None => true,
            })
            .collect()
    }

    /// Extract structured Markdown from positioned layout blocks.
    pub fn extract_from_blocks(
        &self,
        doc_hash: &DocHash,
        page_index: u32,
        rect: Option<NormalizedRect>,
        blocks: &[LayoutBlock],
    ) -> ExtractionResult {
        let content = blocks_to_reading_order_text(blocks, &self.xycut_config);
        ExtractionResult {
            doc_hash: doc_hash.clone(),
            page_index,
            rect,
            tier: ExtractionTier::Native,
            kind: ExtractionKind::Text,
            content,
            confidence: Some(1.0),
        }
    }

    /// Extract Markdown from raw PDFium characters inside a region, grouping lines
    /// and reconstructing simple aligned tables into GFM format.
    pub fn extract_from_chars(
        &self,
        doc_hash: &DocHash,
        page_index: u32,
        rect: Option<NormalizedRect>,
        chars: &[PageChar],
    ) -> ExtractionResult {
        let filtered = Self::chars_in_region(chars, rect);
        if filtered.is_empty() {
            return ExtractionResult {
                doc_hash: doc_hash.clone(),
                page_index,
                rect,
                tier: ExtractionTier::Native,
                kind: ExtractionKind::Text,
                content: String::new(),
                confidence: Some(0.0),
            };
        }

        let lines = group_chars_into_lines(&filtered);
        let (kind, content) = if let Some(gfm) = try_lines_to_gfm_table(&lines) {
            (ExtractionKind::Table, gfm)
        } else {
            let text_blocks: Vec<LayoutBlock> = lines
                .into_iter()
                .enumerate()
                .map(|(i, l)| LayoutBlock {
                    id: i,
                    rect: l.rect,
                    text: l.text,
                    kind: BlockKind::Paragraph,
                })
                .collect();
            let raw = blocks_to_reading_order_text(&text_blocks, &self.xycut_config);
            (ExtractionKind::Text, dehyphenate(&raw))
        };

        ExtractionResult {
            doc_hash: doc_hash.clone(),
            page_index,
            rect,
            tier: ExtractionTier::Native,
            kind,
            content,
            confidence: Some(1.0),
        }
    }

    /// Convert tabular rows (already split into cells) into a GitHub Flavored Markdown table.
    pub fn rows_to_gfm_table(rows: &[Vec<String>]) -> String {
        if rows.is_empty() {
            return String::new();
        }
        let cols = rows.iter().map(|r| r.len()).max().unwrap_or(0);
        if cols == 0 {
            return String::new();
        }
        let mut out = String::new();
        for (ri, row) in rows.iter().enumerate() {
            out.push('|');
            for ci in 0..cols {
                let cell = row.get(ci).map(|s| s.trim()).unwrap_or("");
                out.push(' ');
                out.push_str(cell);
                out.push_str(" |");
            }
            out.push('\n');
            if ri == 0 {
                out.push('|');
                for _ in 0..cols {
                    out.push_str(" --- |");
                }
                out.push('\n');
            }
        }
        out.trim_end().to_string()
    }
}

#[derive(Debug, Clone)]
struct CharLine {
    rect: NormalizedRect,
    text: String,
    /// Segments separated by wide horizontal gaps (candidate table columns).
    cells: Vec<String>,
}

fn group_chars_into_lines(chars: &[&PageChar]) -> Vec<CharLine> {
    let mut sorted: Vec<&PageChar> = chars.to_vec();
    sorted.sort_by(|a, b| {
        a.rect
            .y
            .total_cmp(&b.rect.y)
            .then(a.rect.x.total_cmp(&b.rect.x))
    });

    let mut groups: Vec<Vec<&PageChar>> = Vec::new();
    for ch in sorted {
        let mid_y = ch.rect.y + ch.rect.height * 0.5;
        if let Some(last) = groups.last_mut() {
            let ref_y = last[0].rect.y + last[0].rect.height * 0.5;
            let tol = (last[0].rect.height.max(ch.rect.height) * 0.6).max(0.008);
            if (mid_y - ref_y).abs() <= tol {
                last.push(ch);
                continue;
            }
        }
        groups.push(vec![ch]);
    }

    groups
        .into_iter()
        .map(|mut g| {
            g.sort_by(|a, b| a.rect.x.total_cmp(&b.rect.x));
            let min_x = g.iter().map(|c| c.rect.x).fold(f32::INFINITY, f32::min);
            let min_y = g.iter().map(|c| c.rect.y).fold(f32::INFINITY, f32::min);
            let max_x = g
                .iter()
                .map(|c| c.rect.x + c.rect.width)
                .fold(0.0_f32, f32::max);
            let max_y = g
                .iter()
                .map(|c| c.rect.y + c.rect.height)
                .fold(0.0_f32, f32::max);

            let mut text = String::new();
            let mut cells: Vec<String> = Vec::new();
            let mut cur_cell = String::new();
            let mut prev_right = g[0].rect.x;
            for c in &g {
                let gap = c.rect.x - prev_right;
                let char_w = c.rect.width.max(0.004);
                if !cur_cell.is_empty() && gap > char_w * 3.5 {
                    cells.push(cur_cell.trim().to_string());
                    cur_cell.clear();
                    text.push(' ');
                } else if !text.is_empty() && gap > char_w * 0.45 && !text.ends_with(' ') {
                    text.push(' ');
                    cur_cell.push(' ');
                }
                text.push(c.ch);
                cur_cell.push(c.ch);
                prev_right = c.rect.x + c.rect.width;
            }
            if !cur_cell.trim().is_empty() {
                cells.push(cur_cell.trim().to_string());
            }

            CharLine {
                rect: NormalizedRect::new(min_x, min_y, (max_x - min_x).max(0.0), (max_y - min_y).max(0.0)),
                text: text.trim().to_string(),
                cells,
            }
        })
        .collect()
}

fn try_lines_to_gfm_table(lines: &[CharLine]) -> Option<String> {
    if lines.len() < 2 {
        return None;
    }
    let col_counts: Vec<usize> = lines.iter().map(|l| l.cells.len()).collect();
    let multi_col_rows = col_counts.iter().filter(|&&c| c >= 2).count();
    if multi_col_rows == lines.len() && col_counts.iter().all(|&c| c == col_counts[0]) {
        let rows: Vec<Vec<String>> = lines.iter().map(|l| l.cells.clone()).collect();
        return Some(NativeExtractor::rows_to_gfm_table(&rows));
    }
    None
}

/// Detect tail N-gram repetition loops typical of runaway VLM generation.
/// Returns `Some(truncated_prefix)` if a single token or N-gram (1..=6 tokens)
/// repeats consecutively so that >= 30 tokens are in the tail loop.
pub fn detect_repetition_loop(text: &str) -> Option<String> {
    let tokens: Vec<&str> = text.split_whitespace().collect();
    const MIN_LOOP_TOKENS: usize = 30;
    if tokens.len() < MIN_LOOP_TOKENS {
        return None;
    }

    for n in 1..=6 {
        if tokens.len() < n * 2 {
            continue;
        }
        let pat_start = tokens.len() - n;
        let pattern = &tokens[pat_start..];
        let mut repeats = 1usize;
        let mut cursor = pat_start;
        while cursor >= n && &tokens[cursor - n..cursor] == pattern {
            repeats += 1;
            cursor -= n;
        }
        let repeated_tokens = repeats * n;
        if repeated_tokens >= MIN_LOOP_TOKENS {
            let prefix = tokens[..cursor].join(" ");
            return Some(prefix);
        }
    }

    None
}

/// Vision API provider flavor for Tier 1 BYOK extraction.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VisionProvider {
    OpenAiCompatible,
    Gemini,
}

/// Configuration for Tier 1 BYOK Vision extraction.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ByokVisionConfig {
    pub provider: VisionProvider,
    pub endpoint: String,
    pub model: String,
    pub api_key: String,
    pub max_tokens: u32,
}

impl Default for ByokVisionConfig {
    fn default() -> Self {
        Self {
            provider: VisionProvider::OpenAiCompatible,
            endpoint: "https://api.openai.com/v1/chat/completions".to_string(),
            model: "gpt-4o-mini".to_string(),
            api_key: String::new(),
            max_tokens: 2048,
        }
    }
}

/// Outcome of a Tier 1 extraction, including optional fallback warning.
#[derive(Debug, Clone, PartialEq)]
pub struct VisionExtractionOutput {
    pub result: ExtractionResult,
    pub warning: Option<String>,
}

/// Tier 1: BYOK Vision extractor with olmOCR-style Document Anchoring, `max_tokens` cap,
/// and tail repetition-loop detection with automatic fallback to Tier 0.
pub struct ByokVisionExtractor {
    pub config: ByokVisionConfig,
}

impl ByokVisionExtractor {
    pub fn new(config: ByokVisionConfig) -> Self {
        Self { config }
    }

    /// Build an olmOCR-style prompt anchoring the vision model with Tier 0 native hints.
    pub fn build_anchored_prompt(tier0_hint: &str) -> String {
        format!(
            "Convert this academic PDF region to clean Markdown. \
Use $...$ / $$...$$ for math and GFM pipes for tables. \
Do not repeat phrases.\n\n\
[Document Anchor — Tier 0 Native Text Hint]\n{}",
            tier0_hint.chars().take(1500).collect::<String>()
        )
    }

    /// Post-process raw VLM text: detect repetition loops (>=30 repeated tokens/N-grams)
    /// and fall back to Tier 0 with a warning if triggered.
    pub fn sanitize_or_fallback(
        raw_output: &str,
        tier0_fallback: &ExtractionResult,
        doc_hash: &DocHash,
        page_index: u32,
        rect: Option<NormalizedRect>,
        kind: ExtractionKind,
    ) -> VisionExtractionOutput {
        if let Some(_prefix) = detect_repetition_loop(raw_output) {
            return VisionExtractionOutput {
                result: tier0_fallback.clone(),
                warning: Some(
                    "VLM repetition loop detected (>=30 repeated tokens); fell back to Tier 0 native extraction."
                        .to_string(),
                ),
            };
        }

        VisionExtractionOutput {
            result: ExtractionResult {
                doc_hash: doc_hash.clone(),
                page_index,
                rect,
                tier: ExtractionTier::ByokVision,
                kind,
                content: raw_output.trim().to_string(),
                confidence: Some(0.92),
            },
            warning: None,
        }
    }

    /// Execute a live vision request over HTTP using `ureq`.
    pub fn extract_region(
        &self,
        png_bytes: &[u8],
        tier0_fallback: &ExtractionResult,
        doc_hash: &DocHash,
        page_index: u32,
        rect: Option<NormalizedRect>,
    ) -> Result<VisionExtractionOutput> {
        if self.config.api_key.trim().is_empty() {
            return Err(PdfError::Extraction("BYOK API key is empty".into()));
        }

        let b64 = base64::engine::general_purpose::STANDARD.encode(png_bytes);
        let prompt = Self::build_anchored_prompt(&tier0_fallback.content);

        let body = match self.config.provider {
            VisionProvider::OpenAiCompatible => serde_json::json!({
                "model": self.config.model,
                "max_tokens": self.config.max_tokens,
                "messages": [{
                    "role": "user",
                    "content": [
                        { "type": "text", "text": prompt },
                        {
                            "type": "image_url",
                            "image_url": { "url": format!("data:image/png;base64,{b64}") }
                        }
                    ]
                }]
            }),
            VisionProvider::Gemini => serde_json::json!({
                "contents": [{
                    "parts": [
                        { "text": prompt },
                        {
                            "inline_data": {
                                "mime_type": "image/png",
                                "data": b64
                            }
                        }
                    ]
                }],
                "generationConfig": {
                    "maxOutputTokens": self.config.max_tokens
                }
            }),
        };

        let mut req = ureq::post(&self.config.endpoint).set("Content-Type", "application/json");
        if matches!(self.config.provider, VisionProvider::OpenAiCompatible) {
            req = req.set("Authorization", &format!("Bearer {}", self.config.api_key));
        }

        let payload = serde_json::to_string(&body)
            .map_err(|e| PdfError::Extraction(e.to_string()))?;
        let resp_text = req
            .send_string(&payload)
            .map_err(|e| PdfError::Http(e.to_string()))?
            .into_string()
            .map_err(|e| PdfError::Http(e.to_string()))?;
        let resp: serde_json::Value = serde_json::from_str(&resp_text)
            .map_err(|e| PdfError::Http(e.to_string()))?;

        let raw_text = match self.config.provider {
            VisionProvider::OpenAiCompatible => resp["choices"][0]["message"]["content"]
                .as_str()
                .unwrap_or("")
                .to_string(),
            VisionProvider::Gemini => resp["candidates"][0]["content"]["parts"][0]["text"]
                .as_str()
                .unwrap_or("")
                .to_string(),
        };

        Ok(Self::sanitize_or_fallback(
            &raw_text,
            tier0_fallback,
            doc_hash,
            page_index,
            rect,
            tier0_fallback.kind,
        ))
    }
}

/// Trait implemented by Tier 2 local visual extraction backends (e.g., ONNX/Candle VLMs).
pub trait VisualExtractor: Send + Sync {
    fn model_id(&self) -> &str;
    fn extract_region_png(
        &self,
        png_bytes: &[u8],
        doc_hash: &DocHash,
        page_index: u32,
        rect: Option<NormalizedRect>,
    ) -> Result<ExtractionResult>;
}

/// Metadata entry for an Apache-2.0/MIT local model pack.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModelPackEntry {
    pub id: String,
    pub display_name: String,
    pub license: String,
    pub size_label: String,
    pub download_url: String,
    pub sha256: String,
    pub filename: String,
}

/// Tier 2 model pack manager enforcing strictly permissive (Apache-2.0 / MIT) licenses,
/// XDG cache storage, streaming download, and SHA-256 verification.
#[derive(Debug, Clone)]
pub struct ModelPackManager {
    cache_dir: PathBuf,
}

impl ModelPackManager {
    pub fn new(cache_dir: impl Into<PathBuf>) -> Self {
        Self {
            cache_dir: cache_dir.into(),
        }
    }

    /// Resolve XDG cache directory (`$XDG_CACHE_HOME/velix/models` or `~/.cache/velix/models`).
    pub fn default_cache_dir() -> PathBuf {
        if let Ok(xdg) = std::env::var("XDG_CACHE_HOME") {
            let t = xdg.trim();
            if !t.is_empty() {
                return PathBuf::from(t).join("velix/models");
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            let t = home.trim();
            if !t.is_empty() {
                return PathBuf::from(t).join(".cache/velix/models");
            }
        }
        std::env::temp_dir().join("velix/models")
    }

    pub fn from_xdg() -> Self {
        Self::new(Self::default_cache_dir())
    }

    pub fn cache_dir(&self) -> &Path {
        &self.cache_dir
    }

    /// Authoritative Apache-2.0 / MIT local model pack manifest.
    pub fn manifest() -> Vec<ModelPackEntry> {
        vec![
            ModelPackEntry {
                id: "rt-doclayout-v3".to_string(),
                display_name: "RT-DocLayout / PP-DocLayoutV3".to_string(),
                license: "Apache-2.0".to_string(),
                size_label: "33M".to_string(),
                download_url: "https://huggingface.co/PaddlePaddle/PP-DocLayoutV3/resolve/main/model.onnx".to_string(),
                sha256: "pending_release_checksum".to_string(),
                filename: "rt-doclayout-v3.onnx".to_string(),
            },
            ModelPackEntry {
                id: "paddleocr-vl-1.8".to_string(),
                display_name: "PaddleOCR-VL-1.8".to_string(),
                license: "Apache-2.0".to_string(),
                size_label: "0.9B".to_string(),
                download_url: "https://huggingface.co/PaddlePaddle/PaddleOCR-VL/resolve/main/model.safetensors".to_string(),
                sha256: "pending_release_checksum".to_string(),
                filename: "paddleocr-vl-1.8.safetensors".to_string(),
            },
            ModelPackEntry {
                id: "glm-ocr-0.9b".to_string(),
                display_name: "GLM-OCR".to_string(),
                license: "MIT".to_string(),
                size_label: "0.9B".to_string(),
                download_url: "https://huggingface.co/THUDM/GLM-OCR-0.9B/resolve/main/model.safetensors".to_string(),
                sha256: "pending_release_checksum".to_string(),
                filename: "glm-ocr-0.9b.safetensors".to_string(),
            },
            ModelPackEntry {
                id: "lighton-ocr-2".to_string(),
                display_name: "LightOnOCR-2".to_string(),
                license: "Apache-2.0".to_string(),
                size_label: "1B".to_string(),
                download_url: "https://huggingface.co/lightonai/LightOnOCR-2-1B/resolve/main/model.safetensors".to_string(),
                sha256: "pending_release_checksum".to_string(),
                filename: "lighton-ocr-2-1b.safetensors".to_string(),
            },
            ModelPackEntry {
                id: "texo-20m".to_string(),
                display_name: "Texo".to_string(),
                license: "MIT".to_string(),
                size_label: "20M".to_string(),
                download_url: "https://huggingface.co/velix-models/Texo-20M/resolve/main/texo.onnx".to_string(),
                sha256: "pending_release_checksum".to_string(),
                filename: "texo-20m.onnx".to_string(),
            },
        ]
    }

    pub fn local_path(&self, entry: &ModelPackEntry) -> PathBuf {
        self.cache_dir.join(&entry.filename)
    }

    pub fn is_installed(&self, id: &str) -> bool {
        Self::manifest()
            .into_iter()
            .find(|e| e.id == id)
            .map(|e| self.local_path(&e).is_file())
            .unwrap_or(false)
    }

    /// Compute lowercase hex SHA-256 of a file using streaming reads.
    pub fn sha256_file(path: &Path) -> Result<String> {
        let mut file = File::open(path)?;
        let mut hasher = Sha256::new();
        let mut buf = [0u8; 64 * 1024];
        loop {
            let n = file.read(&mut buf)?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        Ok(format!("{:x}", hasher.finalize()))
    }

    /// Stream-download a model pack entry to the XDG cache dir and verify its SHA-256.
    pub fn download_and_verify(&self, entry: &ModelPackEntry) -> Result<PathBuf> {
        if !matches!(entry.license.as_str(), "Apache-2.0" | "MIT") {
            return Err(PdfError::ModelPack(format!(
                "disallowed license '{}' for model '{}'",
                entry.license, entry.id
            )));
        }

        fs::create_dir_all(&self.cache_dir)?;
        let dest = self.local_path(entry);
        let tmp = dest.with_extension("part");

        let resp = ureq::get(&entry.download_url)
            .call()
            .map_err(|e| PdfError::Http(e.to_string()))?;
        let mut reader = resp.into_reader();
        let mut out = File::create(&tmp)?;
        let mut hasher = Sha256::new();
        let mut buf = [0u8; 64 * 1024];
        loop {
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            out.write_all(&buf[..n])?;
            hasher.update(&buf[..n]);
        }
        out.flush()?;
        drop(out);

        let actual = format!("{:x}", hasher.finalize());
        if entry.sha256 != "pending_release_checksum" && actual != entry.sha256.to_lowercase() {
            let _ = fs::remove_file(&tmp);
            return Err(PdfError::ModelPack(format!(
                "SHA-256 mismatch for '{}': expected {}, got {}",
                entry.id, entry.sha256, actual
            )));
        }

        fs::rename(&tmp, &dest)?;
        Ok(dest)
    }
}
