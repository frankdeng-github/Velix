use std::fs;
use std::path::Path;
use std::time::Instant;

use tempfile::tempdir;
use velix_core::{AnnotationKind, AnnotationRecord, DocHash, HighlightColor, NormalizedRect, PinRecord};
use velix_tauri_lib::state::AppState;

/// Generates a minimal valid 2-page PDF with Helvetica text on both pages.
fn write_sample_pdf(path: &Path) {
    let content1 = "BT /F1 18 Tf 50 720 Td (FlashAttention-2 SRAM Tiling) Tj /F1 12 Tf 0 -30 Td (Tri Dao introduces better parallelism and work partitioning.) Tj ET";
    let content2 = "BT /F1 14 Tf 50 720 Td (Page 2 Deferred Rescaling) Tj /F1 12 Tf 0 -24 Td (Output block normalized once before HBM writeback.) Tj ET";

    let mut pdf = String::from("%PDF-1.4\n");
    let mut offsets = vec![0usize];

    let mut push_obj = |body: &str| {
        offsets.push(pdf.len());
        let id = offsets.len() - 1;
        pdf.push_str(&format!("{id} 0 obj\n{body}\nendobj\n"));
    };

    // 1: Catalog, 2: Pages, 3: Font
    push_obj("<< /Type /Catalog /Pages 2 0 R >>");
    push_obj("<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>");
    push_obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    // 4: Page 1, 5: Content 1
    push_obj("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>");
    push_obj(&format!("<< /Length {} >>\nstream\n{content1}\nendstream", content1.len()));
    // 6: Page 2, 7: Content 2
    push_obj("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 7 0 R >>");
    push_obj(&format!("<< /Length {} >>\nstream\n{content2}\nendstream", content2.len()));

    let xref_pos = pdf.len();
    pdf.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", offsets.len()));
    for off in offsets.iter().skip(1) {
        pdf.push_str(&format!("{off:010} 00000 n \n"));
    }
    pdf.push_str(&format!(
        "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n",
        offsets.len()
    ));

    fs::write(path, pdf.as_bytes()).expect("write sample pdf");
}

#[test]
fn e2e_open_render_extract_annotate_search_export() {
    let tmp = tempdir().expect("tempdir");
    let pdf_path = tmp.path().join("flash_attention_2.pdf");
    write_sample_pdf(&pdf_path);

    let data_dir = tmp.path().join("velix-data");
    let state = AppState::new(data_dir).expect("init AppState");

    // 1. open_pdf (hashes read-only with BLAKE3, probes routes, indexes Tantivy)
    let summary = state.open_pdf(&pdf_path).expect("open_pdf");
    assert_eq!(summary.page_count, 2);
    assert!(summary.short_hash.starts_with("b3:"));

    // 2. render_tile_bytes (zero base64, 12-byte header + RGBA8 pixels, < 150ms)
    let t0 = Instant::now();
    let frame = state
        .render_tile_bytes(&summary.doc_hash, 0, 512, 512, Some(false))
        .expect("render_tile_bytes");
    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
    assert!(elapsed_ms < 150.0, "tile render took {elapsed_ms:.2}ms");

    let w = u32::from_le_bytes(frame[0..4].try_into().unwrap());
    let h = u32::from_le_bytes(frame[4..8].try_into().unwrap());
    assert_eq!(w, 512);
    assert_eq!(h, 512);
    assert_eq!(frame.len(), 12 + (512 * 512 * 4));
    let rgba = &frame[12..];
    let has_non_white = rgba.as_chunks::<4>().0.iter().any(|px| px[0] < 245 || px[1] < 245 || px[2] < 245);
    assert!(has_non_white, "rendered page should contain ink pixels");

    // 3. extract_region_markdown (Tier 0 NativeExtractor)
    let rect = NormalizedRect::new(0.0, 0.0, 1.0, 0.5);
    let extracted = state
        .extract_region_markdown(&summary.doc_hash, 0, rect)
        .expect("extract_region_markdown");
    assert!(!extracted.content.is_empty());

    // 4. upsert_pin & upsert_annotation (real Loro CRDT + SQLite + Tantivy Note)
    let dh = DocHash(summary.doc_hash.clone());
    let pin = PinRecord {
        id: "pin-1".into(),
        doc_hash: dh.clone(),
        page_index: 0,
        rect,
        label: "Fig. 2".into(),
        created_at_ms: 1700000000000,
    };
    state.upsert_pin(pin).expect("upsert_pin");
    assert_eq!(state.list_pins(&summary.doc_hash).unwrap().len(), 1);

    let ann = AnnotationRecord {
        id: "ann-1".into(),
        doc_hash: dh,
        page_index: 0,
        kind: AnnotationKind::Note,
        color: Some(HighlightColor::Ochre),
        rects: vec![rect],
        quote: Some("FlashAttention-2 SRAM Tiling".into()),
        note: Some("Deferred rescaling reduces non-matmul FLOPs".into()),
        created_at_ms: 1700000000001,
        updated_at_ms: 1700000000001,
    };
    state.upsert_annotation(ann).expect("upsert_annotation");
    assert_eq!(state.list_annotations(&summary.doc_hash).unwrap().len(), 1);

    // 5. search_library (Tantivy EN + notes:only)
    let res = state
        .search_library("Deferred rescaling", true)
        .expect("search_library notes_only");
    assert!(!res.hits.is_empty(), "notes_only search should find saved note");

    // 6. export_obsidian_markdown (YAML frontmatter + velix:// deep link)
    let md = state
        .export_obsidian_markdown(&summary.doc_hash)
        .expect("export_obsidian_markdown");
    assert!(md.starts_with("---\n"), "should start with YAML frontmatter");
    assert!(md.contains("velix://open?doc="), "should contain velix:// deep link");
    assert!(md.contains("Deferred rescaling"), "should include annotation note");

    // 7. watched folders CRUD
    state.add_watched_folder("/example/papers", true).expect("add_watched_folder");
    let folders = state.list_watched_folders().expect("list_watched_folders");
    assert_eq!(folders.len(), 1);
    assert!(folders[0].read_only);
    state.remove_watched_folder("/example/papers").expect("remove_watched_folder");
    assert!(state.list_watched_folders().unwrap().is_empty());
}
