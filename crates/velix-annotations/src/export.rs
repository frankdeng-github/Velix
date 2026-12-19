use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;
use velix_core::{AnnotationKind, AnnotationRecord, DeepLink, DocHash};

/// Document bibliographic metadata for Obsidian Markdown and BibTeX export.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExportMetadata {
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<u32>,
    pub citekey: String,
    pub doi: Option<String>,
    pub doc_hash: DocHash,
}

/// Renders an Obsidian-compatible Markdown note with YAML frontmatter,
/// page-grouped excerpts with `velix://open?...` deep links, standalone
/// `$$...$$` formulas, GFM tables, and a BibTeX entry.
pub fn render_obsidian_markdown(meta: &ExportMetadata, annotations: &[AnnotationRecord]) -> String {
    let mut out = String::new();

    // YAML frontmatter
    out.push_str("---\n");
    out.push_str(&format!("title: \"{}\"\n", escape_yaml(&meta.title)));
    out.push_str("authors:\n");
    for author in &meta.authors {
        out.push_str(&format!("  - \"{}\"\n", escape_yaml(author)));
    }
    if let Some(year) = meta.year {
        out.push_str(&format!("year: {year}\n"));
    }
    out.push_str(&format!("citekey: \"{}\"\n", escape_yaml(&meta.citekey)));
    if let Some(doi) = &meta.doi {
        out.push_str(&format!("doi: \"{}\"\n", escape_yaml(doi)));
    }
    out.push_str(&format!("doc_hash: \"{}\"\n", meta.doc_hash.as_str()));
    out.push_str("---\n\n");

    out.push_str(&format!("# {}\n\n", meta.title));

    // Group annotations by 1-based page number
    let mut by_page: BTreeMap<u32, Vec<&AnnotationRecord>> = BTreeMap::new();
    for ann in annotations {
        by_page.entry(ann.page_index + 1).or_default().push(ann);
    }

    for (page_num, items) in by_page {
        out.push_str(&format!("## Page {page_num}\n\n"));
        for ann in items {
            let link = DeepLink {
                doc: meta.doc_hash.clone(),
                page: page_num,
                rect: ann.rects.first().copied(),
            };
            let anchor = format!("[p.{page_num}]({})", link.format());

            match ann.kind {
                AnnotationKind::FormulaExtract => {
                    out.push_str(&format!("- {anchor} Formula:\n\n"));
                    if let Some(quote) = &ann.quote {
                        let trimmed = quote.trim();
                        if trimmed.starts_with("$$") && trimmed.ends_with("$$") {
                            out.push_str(&format!("{trimmed}\n\n"));
                        } else {
                            out.push_str(&format!("$$\n{trimmed}\n$$\n\n"));
                        }
                    }
                }
                AnnotationKind::TableExtract => {
                    out.push_str(&format!("- {anchor} Table:\n\n"));
                    if let Some(quote) = &ann.quote {
                        out.push_str(&format!("{}\n\n", quote.trim()));
                    }
                }
                _ => {
                    if let Some(quote) = &ann.quote {
                        out.push_str(&format!("> {}\n> — {anchor}\n\n", quote.trim()));
                    } else {
                        out.push_str(&format!("- {anchor}\n\n"));
                    }
                }
            }

            if let Some(note) = &ann.note {
                if !note.trim().is_empty() {
                    out.push_str(&format!("Note: {}\n\n", note.trim()));
                }
            }
        }
    }

    // BibTeX block
    out.push_str("## BibTeX\n\n```bibtex\n");
    out.push_str(&render_bibtex(meta));
    out.push_str("\n```\n");

    out
}

/// Renders a standalone BibTeX `@article` entry for the document.
pub fn render_bibtex(meta: &ExportMetadata) -> String {
    let mut lines = vec![format!("@article{{{},", meta.citekey)];
    lines.push(format!("  title = {{{}}},", meta.title));
    if !meta.authors.is_empty() {
        lines.push(format!("  author = {{{}}},", meta.authors.join(" and ")));
    }
    if let Some(year) = meta.year {
        lines.push(format!("  year = {{{year}}},"));
    }
    if let Some(doi) = &meta.doi {
        lines.push(format!("  doi = {{{doi}}},"));
    }
    lines.push("}".to_string());
    lines.join("\n")
}

/// Atomically writes exported Markdown content to `target_path`.
pub fn write_markdown_atomic(target_path: &Path, content: &str) -> io::Result<()> {
    if let Some(parent) = target_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp_path = target_path.with_extension("md.tmp");
    fs::write(&tmp_path, content.as_bytes())?;
    fs::rename(&tmp_path, target_path)?;
    Ok(())
}

fn escape_yaml(input: &str) -> String {
    input.replace('\\', "\\\\").replace('"', "\\\"")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;
    use velix_core::{HighlightColor, NormalizedRect};

    #[test]
    fn obsidian_markdown_and_bibtex_golden_export() {
        let meta = ExportMetadata {
            title: "FlashAttention: Fast and Memory-Efficient Exact Attention".into(),
            authors: vec!["Tri Dao".into(), "Daniel Y. Fu".into()],
            year: Some(2022),
            citekey: "dao2022flashattention".into(),
            doi: Some("10.48550/arXiv.2205.14135".into()),
            doc_hash: DocHash("abc123def456".into()),
        };

        let annotations = vec![
            AnnotationRecord {
                id: "1".into(),
                doc_hash: meta.doc_hash.clone(),
                page_index: 1,
                kind: AnnotationKind::Highlight,
                color: Some(HighlightColor::Indigo),
                rects: vec![NormalizedRect::new(0.1, 0.2, 0.5, 0.04)],
                quote: Some("Tiling reduces HBM accesses.".into()),
                note: Some("Key insight for SRAM.".into()),
                created_at_ms: 1,
                updated_at_ms: 1,
            },
            AnnotationRecord {
                id: "2".into(),
                doc_hash: meta.doc_hash.clone(),
                page_index: 1,
                kind: AnnotationKind::FormulaExtract,
                color: None,
                rects: vec![NormalizedRect::new(0.2, 0.5, 0.6, 0.08)],
                quote: Some("O = \\mathrm{softmax}(QK^\\top / \\sqrt{d}) V".into()),
                note: None,
                created_at_ms: 2,
                updated_at_ms: 2,
            },
            AnnotationRecord {
                id: "3".into(),
                doc_hash: meta.doc_hash.clone(),
                page_index: 2,
                kind: AnnotationKind::TableExtract,
                color: None,
                rects: vec![NormalizedRect::new(0.1, 0.1, 0.8, 0.3)],
                quote: Some("| Model | Speedup |\n|---|---|\n| Flash | 3.0x |".into()),
                note: None,
                created_at_ms: 3,
                updated_at_ms: 3,
            },
        ];

        let md = render_obsidian_markdown(&meta, &annotations);
        assert!(md.contains("citekey: \"dao2022flashattention\""));
        assert!(md.contains("doi: \"10.48550/arXiv.2205.14135\""));
        assert!(md.contains("doc_hash: \"abc123def456\""));
        assert!(md.contains("[p.2](velix://open?doc=abc123def456&page=2&rect=0.1,0.2,0.5,0.04)"));
        assert!(md.contains("$$\nO = \\mathrm{softmax}(QK^\\top / \\sqrt{d}) V\n$$"));
        assert!(md.contains("| Model | Speedup |\n|---|---|\n| Flash | 3.0x |"));
        assert!(md.contains("@article{dao2022flashattention,"));
        assert!(md.contains("author = {Tri Dao and Daniel Y. Fu},"));

        let dir = TempDir::new().unwrap();
        let target = dir.path().join("vault/dao2022.md");
        write_markdown_atomic(&target, &md).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), md);
    }
}
