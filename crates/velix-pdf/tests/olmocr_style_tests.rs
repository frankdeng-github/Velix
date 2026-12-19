use std::fs;
use std::io::Write;
use std::sync::Mutex;

static PDFIUM_TEST_LOCK: Mutex<()> = Mutex::new(());
use velix_core::types::{DocHash, ExtractionKind, ExtractionResult, ExtractionTier, NormalizedRect, PageRouteClass};
use velix_pdf::{
    blocks_to_reading_order_text, classify_page_metrics, compute_auto_crop_box, dehyphenate,
    detect_repetition_loop, format_region_deeplink, order_blocks_xycut, BlockKind,
    ByokVisionExtractor, HybridRoutingProbe, LayoutBlock, ModelPackManager, NativeExtractor,
    PageChar, PdfEngineHandle, RawPageMetrics, RequestPriority, XyCutConfig,
};

fn make_minimal_pdf(text: &str) -> Vec<u8> {
    let stream = format!("BT /F1 18 Tf 72 720 Td ({text}) Tj ET");
    let obj1 = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
    let obj2 = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
    let obj3 = "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n";
    let obj4 = format!(
        "4 0 obj\n<< /Length {} >>\nstream\n{stream}\nendstream\nendobj\n",
        stream.len()
    );
    let obj5 = "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";

    let mut pdf = Vec::new();
    pdf.extend_from_slice(b"%PDF-1.4\n");
    let mut offsets = vec![0usize];

    for obj in [obj1, obj2, obj3, obj4.as_str(), obj5] {
        offsets.push(pdf.len());
        pdf.extend_from_slice(obj.as_bytes());
    }

    let xref_start = pdf.len();
    pdf.extend_from_slice(format!("xref\n0 {}\n", offsets.len()).as_bytes());
    pdf.extend_from_slice(b"0000000000 65535 f \n");
    for off in offsets.iter().skip(1) {
        pdf.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    pdf.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_start}\n%%EOF\n",
            offsets.len()
        )
        .as_bytes(),
    );
    pdf
}

#[test]
fn test_text_presence_and_deeplink() {
    let doc_hash = DocHash("abcdef0123456789".into());
    let rect = NormalizedRect::new(0.1, 0.2, 0.5, 0.25);
    let link = format_region_deeplink(&doc_hash, 2, Some(rect));
    assert_eq!(link, "velix://open?doc=abcdef0123456789&page=3&rect=0.1,0.2,0.5,0.25");

    let extractor = NativeExtractor::new();
    let blocks = vec![LayoutBlock {
        id: 1,
        rect,
        text: "FlashAttention uses SRAM tiling to avoid HBM bottleneck.".into(),
        kind: BlockKind::Paragraph,
    }];
    let res = extractor.extract_from_blocks(&doc_hash, 2, Some(rect), &blocks);
    assert_eq!(res.tier, ExtractionTier::Native);
    assert!(res.content.contains("FlashAttention"));
    assert!(res.content.contains("SRAM tiling"));
}

#[test]
fn test_header_footer_suppression() {
    let blocks = vec![
        LayoutBlock {
            id: 0,
            rect: NormalizedRect::new(0.1, 0.01, 0.8, 0.03),
            text: "IEEE Transactions on Pattern Analysis 2025".into(),
            kind: BlockKind::Paragraph,
        },
        LayoutBlock {
            id: 1,
            rect: NormalizedRect::new(0.1, 0.20, 0.8, 0.15),
            text: "Real body paragraph content stays intact.".into(),
            kind: BlockKind::Paragraph,
        },
        LayoutBlock {
            id: 2,
            rect: NormalizedRect::new(0.45, 0.955, 0.1, 0.03),
            text: "Page 7".into(),
            kind: BlockKind::Paragraph,
        },
    ];

    let text = blocks_to_reading_order_text(&blocks, &XyCutConfig::default());
    assert!(text.contains("Real body paragraph content"));
    assert!(!text.contains("IEEE Transactions"));
    assert!(!text.contains("Page 7"));
}

#[test]
fn test_dual_column_xycut_reading_order_and_dehyphenation() {
    let blocks = vec![
        LayoutBlock {
            id: 0,
            rect: NormalizedRect::new(0.08, 0.08, 0.84, 0.08),
            text: "Attention Is All You Need".into(),
            kind: BlockKind::Title,
        },
        LayoutBlock {
            id: 1,
            rect: NormalizedRect::new(0.08, 0.20, 0.39, 0.20),
            text: "Left column first para-\ngraph starts here.".into(),
            kind: BlockKind::Paragraph,
        },
        LayoutBlock {
            id: 2,
            rect: NormalizedRect::new(0.08, 0.44, 0.39, 0.20),
            text: "Left column second paragraph.".into(),
            kind: BlockKind::Paragraph,
        },
        LayoutBlock {
            id: 3,
            rect: NormalizedRect::new(0.53, 0.20, 0.39, 0.20),
            text: "Right column first paragraph.".into(),
            kind: BlockKind::Paragraph,
        },
        LayoutBlock {
            id: 4,
            rect: NormalizedRect::new(0.53, 0.44, 0.39, 0.20),
            text: "Right column second paragraph.".into(),
            kind: BlockKind::Paragraph,
        },
    ];

    let ordered = order_blocks_xycut(&blocks, &XyCutConfig::default());
    let ids: Vec<usize> = ordered.iter().map(|b| b.id).collect();
    assert_eq!(ids, vec![0, 1, 2, 3, 4]);

    let joined = dehyphenate("Left column first para-\ngraph starts here.");
    assert_eq!(joined, "Left column first paragraph starts here.");
}

#[test]
fn test_table_cell_adjacency_gfm() {
    let rows = vec![
        vec!["Model".into(), "Latency".into(), "License".into()],
        vec!["RT-DocLayout".into(), "12ms".into(), "Apache-2.0".into()],
        vec!["Texo 20M".into(), "18ms".into(), "MIT".into()],
    ];
    let gfm = NativeExtractor::rows_to_gfm_table(&rows);
    let lines: Vec<&str> = gfm.lines().collect();
    assert_eq!(lines.len(), 4);
    assert_eq!(lines[0], "| Model | Latency | License |");
    assert_eq!(lines[1], "| --- | --- | --- |");
    assert_eq!(lines[2], "| RT-DocLayout | 12ms | Apache-2.0 |");
    assert_eq!(lines[3], "| Texo 20M | 18ms | MIT |");

    // Also test char-based extraction grouping into a GFM table.
    let mut chars = Vec::new();
    let push_word = |chars: &mut Vec<PageChar>, word: &str, x0: f32, y0: f32| {
        for (i, ch) in word.chars().enumerate() {
            chars.push(PageChar {
                ch,
                rect: NormalizedRect::new(x0 + i as f32 * 0.01, y0, 0.009, 0.02),
                font_size_pt: 10.0,
                is_hidden: false,
            });
        }
    };
    push_word(&mut chars, "Key", 0.10, 0.20);
    push_word(&mut chars, "Val", 0.40, 0.20);
    push_word(&mut chars, "A", 0.10, 0.26);
    push_word(&mut chars, "1", 0.40, 0.26);

    let extractor = NativeExtractor::new();
    let res = extractor.extract_from_chars(&DocHash("deadbeef".into()), 0, None, &chars);
    assert_eq!(res.kind, ExtractionKind::Table);
    assert!(res.content.contains("| Key | Val |"));
    assert!(res.content.contains("| A | 1 |"));
}

#[test]
fn test_hybrid_routing_probe_classifications() {
    let probe = HybridRoutingProbe::new();

    // CleanNative
    let clean = RawPageMetrics {
        page_index: 0,
        visible_chars: 1200,
        hidden_chars: 0,
        replacement_chars: 2,
        pua_chars: 0,
        image_coverage: 0.05,
        has_dense_math_or_tables: false,
    };
    let (metrics, elapsed_us) = probe.probe_raw(&clean);
    assert_eq!(metrics.route_class, PageRouteClass::CleanNative);
    assert!(elapsed_us < 2_000, "probe should be < 2ms/page");

    // BadCMap via replacement char > 2%
    let bad_repl = RawPageMetrics {
        page_index: 1,
        visible_chars: 100,
        hidden_chars: 0,
        replacement_chars: 5,
        pua_chars: 0,
        image_coverage: 0.0,
        has_dense_math_or_tables: false,
    };
    assert_eq!(classify_page_metrics(&bad_repl), PageRouteClass::BadCMap);

    // BadCMap via PUA > 5%
    let bad_pua = RawPageMetrics {
        page_index: 2,
        visible_chars: 100,
        hidden_chars: 0,
        replacement_chars: 0,
        pua_chars: 6,
        image_coverage: 0.0,
        has_dense_math_or_tables: false,
    };
    assert_eq!(classify_page_metrics(&bad_pua), PageRouteClass::BadCMap);

    // ScannedImage via hidden Tr=3 / <1pt OCR layer
    let hidden_ocr = RawPageMetrics {
        page_index: 3,
        visible_chars: 10,
        hidden_chars: 400,
        replacement_chars: 0,
        pua_chars: 0,
        image_coverage: 0.85,
        has_dense_math_or_tables: false,
    };
    assert_eq!(classify_page_metrics(&hidden_ocr), PageRouteClass::ScannedImage);

    // ScannedImage pure image
    let pure_scan = RawPageMetrics {
        page_index: 4,
        visible_chars: 0,
        hidden_chars: 0,
        replacement_chars: 0,
        pua_chars: 0,
        image_coverage: 0.90,
        has_dense_math_or_tables: false,
    };
    assert_eq!(classify_page_metrics(&pure_scan), PageRouteClass::ScannedImage);
}

#[test]
fn test_vlm_repetition_loop_fallback() {
    let normal = "Theorem 1. Let x be a bounded sequence in a compact metric space.";
    assert!(detect_repetition_loop(normal).is_none());

    // 35 repeated tokens in tail loop
    let loop_text = format!("Intro sentence. {}", "alpha ".repeat(35));
    let truncated = detect_repetition_loop(&loop_text);
    assert_eq!(truncated.as_deref(), Some("Intro sentence."));

    let tier0 = ExtractionResult {
        doc_hash: DocHash("abc123".into()),
        page_index: 0,
        rect: None,
        tier: ExtractionTier::Native,
        kind: ExtractionKind::Text,
        content: "Clean native fallback text.".into(),
        confidence: Some(1.0),
    };
    let out = ByokVisionExtractor::sanitize_or_fallback(
        &loop_text,
        &tier0,
        &DocHash("abc123".into()),
        0,
        None,
        ExtractionKind::Text,
    );
    assert_eq!(out.result.tier, ExtractionTier::Native);
    assert_eq!(out.result.content, "Clean native fallback text.");
    assert!(out.warning.is_some());
}

#[test]
fn test_model_pack_manifest_permissive_licenses_only() {
    let manifest = ModelPackManager::manifest();
    assert_eq!(manifest.len(), 5);
    for entry in &manifest {
        assert!(
            matches!(entry.license.as_str(), "Apache-2.0" | "MIT"),
            "forbidden license for {}: {}",
            entry.id,
            entry.license
        );
    }
}

#[test]
fn test_real_pdfium_render_and_tile_cache_roundtrip() {
    let _guard = PDFIUM_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let dir = tempfile::tempdir().expect("tempdir");
    let pdf_path = dir.path().join("sample.pdf");
    let mut f = fs::File::create(&pdf_path).expect("create pdf");
    f.write_all(&make_minimal_pdf("Hello Velix PDFium"))
        .expect("write pdf");
    drop(f);

    let engine = PdfEngineHandle::start(8).expect("start pdfium actor");
    let info = engine
        .open_document("sample-doc", &pdf_path)
        .expect("open document");
    assert_eq!(info.page_count, 1);
    assert_eq!(info.pages.len(), 1);
    assert!((info.pages[0].width_pt - 612.0).abs() < 1.0);
    assert!((info.pages[0].height_pt - 792.0).abs() < 1.0);

    // First render: cache miss
    let tile1 = engine
        .render_tile("sample-doc", 0, 200, 258, None, RequestPriority::ViewportTile)
        .expect("render tile 1");
    assert!(!tile1.cache_hit);
    assert_eq!(tile1.rgba.len(), 200 * 258 * 4);

    // Auto-crop detects non-white text region with margin
    let crop = compute_auto_crop_box(&tile1.rgba, tile1.width, tile1.height);
    assert!(crop.width < 1.0 && crop.height < 1.0);

    // Second identical render: cache hit
    let tile2 = engine
        .render_tile("sample-doc", 0, 200, 258, None, RequestPriority::ViewportTile)
        .expect("render tile 2");
    assert!(tile2.cache_hit);
    assert_eq!(tile2.rgba, tile1.rgba);

    // Asymmetric auto-crop renders cleanly with uniform aspect-preserving scaling
    let cropped_tile = engine
        .render_tile(
            "sample-doc",
            0,
            240,
            300,
            Some(NormalizedRect::new(0.1, 0.05, 0.7, 0.9)),
            RequestPriority::ViewportTile,
        )
        .expect("render asymmetric cropped tile");
    assert_eq!(cropped_tile.rgba.len(), 240 * 300 * 4);
    assert!(
        cropped_tile.rgba.as_chunks::<4>().0.iter().any(|px| px[0] < 245 || px[1] < 245 || px[2] < 245),
        "cropped tile should contain rendered ink pixels"
    );

    // HiDPI PNG region crop starts with PNG magic header
    let png = engine
        .render_region_png(
            "sample-doc",
            0,
            NormalizedRect::new(0.05, 0.05, 0.6, 0.2),
            300,
        )
        .expect("render region png");
    assert!(png.starts_with(&[137, 80, 78, 71, 13, 10, 26, 10]));

    // Text layout extraction sees the rendered string
    let layout = engine
        .extract_text_layout("sample-doc", 0)
        .expect("extract text layout");
    assert!(layout.text.contains("Hello Velix PDFium"), "got: {}", layout.text);

    // Page probe classifies as CleanNative or HybridEnhanced (never BadCMap/ScannedImage)
    let metrics = engine.probe_page("sample-doc", 0).expect("probe page");
    assert_eq!(metrics.route_class, PageRouteClass::CleanNative);

    engine.close_document("sample-doc").expect("close doc");
    engine.shutdown();
}

#[test]
fn test_real_pdfium_outline_bookmark_page_indices() {
    let _guard = PDFIUM_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let objects = [
        "1 0 obj\n<< /Type /Catalog /Pages 2 0 R /Outlines 5 0 R >>\nendobj\n",
        "2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n",
        "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n",
        "4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n",
        "5 0 obj\n<< /Type /Outlines /First 6 0 R /Last 7 0 R /Count 2 >>\nendobj\n",
        "6 0 obj\n<< /Title (Chapter 1) /Parent 5 0 R /Next 7 0 R /Dest [3 0 R /Fit] >>\nendobj\n",
        "7 0 obj\n<< /Title (Chapter 2) /Parent 5 0 R /Prev 6 0 R /Dest [4 0 R /Fit] >>\nendobj\n",
    ];

    let mut pdf = Vec::new();
    pdf.extend_from_slice(b"%PDF-1.4\n");
    let mut offsets = vec![0usize];
    for obj in objects {
        offsets.push(pdf.len());
        pdf.extend_from_slice(obj.as_bytes());
    }
    let xref_start = pdf.len();
    pdf.extend_from_slice(format!("xref\n0 {}\n", offsets.len()).as_bytes());
    pdf.extend_from_slice(b"0000000000 65535 f \n");
    for off in offsets.iter().skip(1) {
        pdf.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    pdf.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_start}\n%%EOF\n",
            offsets.len()
        )
        .as_bytes(),
    );

    let dir = tempfile::tempdir().expect("tempdir");
    let pdf_path = dir.path().join("bookmarked.pdf");
    fs::write(&pdf_path, &pdf).expect("write bookmarked pdf");

    let engine = PdfEngineHandle::start(4).expect("start pdfium actor");
    let info = engine
        .open_document("bookmarked-doc", &pdf_path)
        .expect("open bookmarked pdf");
    assert_eq!(info.page_count, 2);
    assert_eq!(info.outline.len(), 2);
    assert_eq!(info.outline[0].title, "Chapter 1");
    assert_eq!(info.outline[0].page_index, Some(0));
    assert_eq!(info.outline[1].title, "Chapter 2");
    assert_eq!(info.outline[1].page_index, Some(1));

    engine.close_document("bookmarked-doc").expect("close doc");
    engine.shutdown();
}
