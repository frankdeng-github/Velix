use crate::error::{PdfError, Result};
use crate::routing_probe::{HybridRoutingProbe, RawPageMetrics};
use libloading::{Library, Symbol};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap, VecDeque};
use std::ffi::{c_char, c_double, c_int, c_uint, c_ulong, c_void, CString};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};
use std::sync::{mpsc, Arc, Condvar, Mutex};
use std::thread;
use std::time::Instant;
use velix_core::types::{NormalizedRect, PageProbeMetrics};

// PDFium C API opaque handle types
type FpdfDocument = *mut c_void;
type FpdfPage = *mut c_void;
type FpdfBitmap = *mut c_void;
type FpdfTextPage = *mut c_void;
type FpdfBookmark = *mut c_void;
type FpdfDest = *mut c_void;
type FpdfAction = *mut c_void;

const FPDF_ANNOT: c_int = 0x01;
const FPDF_LCD_TEXT: c_int = 0x02;
const FPDF_REVERSE_BYTE_ORDER: c_int = 0x10;
const FPDF_BITMAP_BGRA: c_int = 4;

/// Rendering priority levels (higher variant value = higher priority).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum RequestPriority {
    PageProbe = 1,
    TextExtract = 2,
    Prefetch = 3,
    ViewportTile = 4,
    ViewportPreview = 5,
}

/// Rendered RGBA8 tile returned over raw binary IPC (zero base64).
#[derive(Debug, Clone, PartialEq)]
pub struct RenderedTile {
    pub width: u32,
    pub height: u32,
    /// Raw RGBA8 pixel buffer (`width * height * 4` bytes).
    pub rgba: Vec<u8>,
    pub elapsed_ms: f64,
    pub cache_hit: bool,
}

/// Basic metadata for a single PDF page.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageMeta {
    pub page_index: u32,
    pub width_pt: f32,
    pub height_pt: f32,
}

/// Hierarchical table-of-contents outline entry.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OutlineItem {
    pub title: String,
    pub page_index: Option<u32>,
    pub children: Vec<OutlineItem>,
}

/// Document metadata returned by `PdfEngineHandle::open_document`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DocumentInfo {
    pub doc_id: String,
    pub file_path: String,
    pub page_count: u32,
    pub pages: Vec<PageMeta>,
    pub outline: Vec<OutlineItem>,
}

/// A single extracted character with normalized top-left bbox `[0.0, 1.0]`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageChar {
    pub ch: char,
    pub rect: NormalizedRect,
    pub font_size_pt: f32,
    pub is_hidden: bool,
}

/// Extracted text layout for a page.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageTextLayout {
    pub page_index: u32,
    pub text: String,
    pub chars: Vec<PageChar>,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct TileCacheKey {
    doc_id: String,
    page_index: u32,
    width: u32,
    height: u32,
    crop_bits: [u32; 4],
}

impl TileCacheKey {
    fn new(
        doc_id: String,
        page_index: u32,
        width: u32,
        height: u32,
        crop: Option<NormalizedRect>,
    ) -> Self {
        let crop_bits = match crop {
            Some(r) => [
                r.x.to_bits(),
                r.y.to_bits(),
                r.width.to_bits(),
                r.height.to_bits(),
            ],
            None => [0, 0, 1.0_f32.to_bits(), 1.0_f32.to_bits()],
        };
        Self {
            doc_id,
            page_index,
            width,
            height,
            crop_bits,
        }
    }
}

/// Bounded LRU tile cache keeping raw RGBA buffers in memory.
struct LruTileCache {
    capacity: usize,
    entries: HashMap<TileCacheKey, Arc<Vec<u8>>>,
    order: VecDeque<TileCacheKey>,
}

impl LruTileCache {
    fn new(capacity: usize) -> Self {
        Self {
            capacity: capacity.max(1),
            entries: HashMap::new(),
            order: VecDeque::new(),
        }
    }

    fn get(&mut self, key: &TileCacheKey) -> Option<Arc<Vec<u8>>> {
        if let Some(val) = self.entries.get(key).cloned() {
            self.order.retain(|k| k != key);
            self.order.push_back(key.clone());
            Some(val)
        } else {
            None
        }
    }

    fn insert(&mut self, key: TileCacheKey, rgba: Vec<u8>) -> Arc<Vec<u8>> {
        let arc = Arc::new(rgba);
        if self.entries.contains_key(&key) {
            self.order.retain(|k| k != &key);
        } else if self.entries.len() >= self.capacity {
            if let Some(oldest) = self.order.pop_front() {
                self.entries.remove(&oldest);
            }
        }
        self.order.push_back(key.clone());
        self.entries.insert(key, Arc::clone(&arc));
        arc
    }
}

/// Resolve the platform-specific PDFium shared library file name.
pub fn platform_pdfium_filename() -> &'static str {
    if cfg!(target_os = "macos") {
        "libpdfium.dylib"
    } else if cfg!(target_os = "windows") {
        "pdfium.dll"
    } else {
        "libpdfium.so"
    }
}

/// Locate the PDFium shared library dynamically:
/// 1. `VELIX_PDFIUM_PATH` environment variable (if file exists)
/// 2. Explicit `resource_dir` hint (`resources/pdfium/<lib>`, `pdfium/<lib>`, `<lib>`)
/// 3. `<cwd>/src-tauri/resources/pdfium/<platform-lib>`
/// 4. `<workspace_root>/src-tauri/resources/pdfium/<platform-lib>` (relative to manifest dir)
/// 5. Relative to `current_exe()` (direct, macOS `.app/Contents/Resources`, Linux `../lib/*`)
pub fn resolve_pdfium_path_with_hint(resource_dir: Option<&Path>) -> Result<PathBuf> {
    let lib_name = platform_pdfium_filename();

    if let Ok(val) = std::env::var("VELIX_PDFIUM_PATH") {
        let p = PathBuf::from(val.trim());
        if p.is_file() {
            return Ok(p);
        }
    }

    let mut candidates = Vec::new();
    if let Some(res_dir) = resource_dir {
        candidates.push(res_dir.join("resources/pdfium").join(lib_name));
        candidates.push(res_dir.join("pdfium").join(lib_name));
        candidates.push(res_dir.join(lib_name));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("src-tauri/resources/pdfium").join(lib_name));
    }
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(
        manifest
            .join("../../src-tauri/resources/pdfium")
            .join(lib_name),
    );
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("resources/pdfium").join(lib_name));
            candidates.push(dir.join(lib_name));
            candidates.push(dir.join("../Resources/resources/pdfium").join(lib_name));
            candidates.push(dir.join("../Resources").join(lib_name));
            candidates.push(dir.join("../lib/Velix/resources/pdfium").join(lib_name));
            candidates.push(dir.join("../lib/velix/resources/pdfium").join(lib_name));
            candidates.push(dir.join("../lib/velix-tauri/resources/pdfium").join(lib_name));
        }
    }

    for candidate in candidates {
        if candidate.is_file() {
            return Ok(candidate);
        }
    }

    Err(PdfError::LibraryNotFound)
}

/// Locate the PDFium shared library dynamically without an explicit resource directory hint.
pub fn resolve_pdfium_path() -> Result<PathBuf> {
    resolve_pdfium_path_with_hint(None)
}

/// Computes a smart whitespace auto-crop box from an RGBA8 rendered page image,
/// keeping a 2% safety margin around non-white pixels.
pub fn compute_auto_crop_box(rgba: &[u8], width: u32, height: u32) -> NormalizedRect {
    if width == 0 || height == 0 || rgba.len() < (width * height * 4) as usize {
        return NormalizedRect::new(0.0, 0.0, 1.0, 1.0);
    }

    let w = width as usize;
    let h = height as usize;
    let mut min_x = w;
    let mut min_y = h;
    let mut max_x = 0usize;
    let mut max_y = 0usize;
    let mut found = false;

    for y in 0..h {
        let row = y * w * 4;
        for x in 0..w {
            let idx = row + x * 4;
            let r = rgba[idx];
            let g = rgba[idx + 1];
            let b = rgba[idx + 2];
            let a = rgba[idx + 3];
            // Non-white content threshold (ignore near-white paper pixels).
            if a > 10 && (r < 245 || g < 245 || b < 245) {
                if x < min_x {
                    min_x = x;
                }
                if y < min_y {
                    min_y = y;
                }
                if x > max_x {
                    max_x = x;
                }
                if y > max_y {
                    max_y = y;
                }
                found = true;
            }
        }
    }

    if !found {
        return NormalizedRect::new(0.0, 0.0, 1.0, 1.0);
    }

    let margin = 0.02_f32;
    let x0 = (min_x as f32 / w as f32 - margin).clamp(0.0, 1.0);
    let y0 = (min_y as f32 / h as f32 - margin).clamp(0.0, 1.0);
    let x1 = ((max_x + 1) as f32 / w as f32 + margin).clamp(0.0, 1.0);
    let y1 = ((max_y + 1) as f32 / h as f32 + margin).clamp(0.0, 1.0);

    NormalizedRect::new(x0, y0, (x1 - x0).max(0.05), (y1 - y0).max(0.05))
}

/// Encode an RGBA8 pixel buffer as PNG bytes.
pub fn encode_rgba_png(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>> {
    let mut buf = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut buf, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder
            .write_header()
            .map_err(|e| PdfError::PngEncode(e.to_string()))?;
        writer
            .write_image_data(rgba)
            .map_err(|e| PdfError::PngEncode(e.to_string()))?;
    }
    Ok(buf)
}

/// Dynamic wrapper around PDFium C API. Strictly owned by the single actor thread.
struct PdfiumFfi {
    _lib: Library,
    _init: unsafe extern "C" fn(),
    destroy: unsafe extern "C" fn(),
    load_document: unsafe extern "C" fn(*const c_char, *const c_char) -> FpdfDocument,
    get_last_error: unsafe extern "C" fn() -> c_ulong,
    close_document: unsafe extern "C" fn(FpdfDocument),
    get_page_count: unsafe extern "C" fn(FpdfDocument) -> c_int,
    load_page: unsafe extern "C" fn(FpdfDocument, c_int) -> FpdfPage,
    close_page: unsafe extern "C" fn(FpdfPage),
    get_page_width_f: unsafe extern "C" fn(FpdfPage) -> f32,
    get_page_height_f: unsafe extern "C" fn(FpdfPage) -> f32,
    bitmap_create_ex:
        unsafe extern "C" fn(c_int, c_int, c_int, *mut c_void, c_int) -> FpdfBitmap,
    bitmap_fill_rect: unsafe extern "C" fn(FpdfBitmap, c_int, c_int, c_int, c_int, c_ulong),
    bitmap_get_buffer: unsafe extern "C" fn(FpdfBitmap) -> *mut c_void,
    bitmap_destroy: unsafe extern "C" fn(FpdfBitmap),
    render_page_bitmap:
        unsafe extern "C" fn(FpdfBitmap, FpdfPage, c_int, c_int, c_int, c_int, c_int, c_int),
    text_load_page: unsafe extern "C" fn(FpdfPage) -> FpdfTextPage,
    text_close_page: unsafe extern "C" fn(FpdfTextPage),
    text_count_chars: unsafe extern "C" fn(FpdfTextPage) -> c_int,
    text_get_unicode: unsafe extern "C" fn(FpdfTextPage, c_int) -> c_uint,
    text_get_font_size: unsafe extern "C" fn(FpdfTextPage, c_int) -> c_double,
    text_get_char_box: unsafe extern "C" fn(
        FpdfTextPage,
        c_int,
        *mut c_double,
        *mut c_double,
        *mut c_double,
        *mut c_double,
    ) -> c_int,
    bookmark_get_first_child: unsafe extern "C" fn(FpdfDocument, FpdfBookmark) -> FpdfBookmark,
    bookmark_get_next_sibling: unsafe extern "C" fn(FpdfDocument, FpdfBookmark) -> FpdfBookmark,
    bookmark_get_title: unsafe extern "C" fn(FpdfBookmark, *mut c_void, c_ulong) -> c_ulong,
    bookmark_get_dest: unsafe extern "C" fn(FpdfDocument, FpdfBookmark) -> FpdfDest,
    bookmark_get_action: unsafe extern "C" fn(FpdfBookmark) -> FpdfAction,
    action_get_dest: unsafe extern "C" fn(FpdfDocument, FpdfAction) -> FpdfDest,
    dest_get_dest_page_index: unsafe extern "C" fn(FpdfDocument, FpdfDest) -> c_int,
}

macro_rules! load_sym {
    ($lib:expr, $name:expr, $ty:ty) => {{
        let sym: Symbol<'_, $ty> = $lib
            .get($name.as_bytes())
            .map_err(|e| PdfError::SymbolLoad($name.to_string(), e.to_string()))?;
        *sym
    }};
}

impl PdfiumFfi {
    unsafe fn load(path: &Path) -> Result<Self> {
        let lib = Library::new(path).map_err(|e| PdfError::LibraryLoad(e.to_string()))?;

        let init = load_sym!(lib, "FPDF_InitLibrary", unsafe extern "C" fn());
        let destroy = load_sym!(lib, "FPDF_DestroyLibrary", unsafe extern "C" fn());
        let load_document = load_sym!(
            lib,
            "FPDF_LoadDocument",
            unsafe extern "C" fn(*const c_char, *const c_char) -> FpdfDocument
        );
        let get_last_error = load_sym!(lib, "FPDF_GetLastError", unsafe extern "C" fn() -> c_ulong);
        let close_document = load_sym!(lib, "FPDF_CloseDocument", unsafe extern "C" fn(FpdfDocument));
        let get_page_count =
            load_sym!(lib, "FPDF_GetPageCount", unsafe extern "C" fn(FpdfDocument) -> c_int);
        let load_page = load_sym!(
            lib,
            "FPDF_LoadPage",
            unsafe extern "C" fn(FpdfDocument, c_int) -> FpdfPage
        );
        let close_page = load_sym!(lib, "FPDF_ClosePage", unsafe extern "C" fn(FpdfPage));
        let get_page_width_f =
            load_sym!(lib, "FPDF_GetPageWidthF", unsafe extern "C" fn(FpdfPage) -> f32);
        let get_page_height_f =
            load_sym!(lib, "FPDF_GetPageHeightF", unsafe extern "C" fn(FpdfPage) -> f32);
        let bitmap_create_ex = load_sym!(
            lib,
            "FPDFBitmap_CreateEx",
            unsafe extern "C" fn(c_int, c_int, c_int, *mut c_void, c_int) -> FpdfBitmap
        );
        let bitmap_fill_rect = load_sym!(
            lib,
            "FPDFBitmap_FillRect",
            unsafe extern "C" fn(FpdfBitmap, c_int, c_int, c_int, c_int, c_ulong)
        );
        let bitmap_get_buffer =
            load_sym!(lib, "FPDFBitmap_GetBuffer", unsafe extern "C" fn(FpdfBitmap) -> *mut c_void);
        let bitmap_destroy =
            load_sym!(lib, "FPDFBitmap_Destroy", unsafe extern "C" fn(FpdfBitmap));
        let render_page_bitmap = load_sym!(
            lib,
            "FPDF_RenderPageBitmap",
            unsafe extern "C" fn(FpdfBitmap, FpdfPage, c_int, c_int, c_int, c_int, c_int, c_int)
        );
        let text_load_page =
            load_sym!(lib, "FPDFText_LoadPage", unsafe extern "C" fn(FpdfPage) -> FpdfTextPage);
        let text_close_page =
            load_sym!(lib, "FPDFText_ClosePage", unsafe extern "C" fn(FpdfTextPage));
        let text_count_chars =
            load_sym!(lib, "FPDFText_CountChars", unsafe extern "C" fn(FpdfTextPage) -> c_int);
        let text_get_unicode = load_sym!(
            lib,
            "FPDFText_GetUnicode",
            unsafe extern "C" fn(FpdfTextPage, c_int) -> c_uint
        );
        let text_get_font_size = load_sym!(
            lib,
            "FPDFText_GetFontSize",
            unsafe extern "C" fn(FpdfTextPage, c_int) -> c_double
        );
        let text_get_char_box = load_sym!(
            lib,
            "FPDFText_GetCharBox",
            unsafe extern "C" fn(
                FpdfTextPage,
                c_int,
                *mut c_double,
                *mut c_double,
                *mut c_double,
                *mut c_double,
            ) -> c_int
        );
        let bookmark_get_first_child = load_sym!(
            lib,
            "FPDFBookmark_GetFirstChild",
            unsafe extern "C" fn(FpdfDocument, FpdfBookmark) -> FpdfBookmark
        );
        let bookmark_get_next_sibling = load_sym!(
            lib,
            "FPDFBookmark_GetNextSibling",
            unsafe extern "C" fn(FpdfDocument, FpdfBookmark) -> FpdfBookmark
        );
        let bookmark_get_title = load_sym!(
            lib,
            "FPDFBookmark_GetTitle",
            unsafe extern "C" fn(FpdfBookmark, *mut c_void, c_ulong) -> c_ulong
        );
        let bookmark_get_dest = load_sym!(
            lib,
            "FPDFBookmark_GetDest",
            unsafe extern "C" fn(FpdfDocument, FpdfBookmark) -> FpdfDest
        );
        let bookmark_get_action = load_sym!(
            lib,
            "FPDFBookmark_GetAction",
            unsafe extern "C" fn(FpdfBookmark) -> FpdfAction
        );
        let action_get_dest = load_sym!(
            lib,
            "FPDFAction_GetDest",
            unsafe extern "C" fn(FpdfDocument, FpdfAction) -> FpdfDest
        );
        let dest_get_dest_page_index = load_sym!(
            lib,
            "FPDFDest_GetDestPageIndex",
            unsafe extern "C" fn(FpdfDocument, FpdfDest) -> c_int
        );

        init();

        Ok(Self {
            _lib: lib,
            _init: init,
            destroy,
            load_document,
            get_last_error,
            close_document,
            get_page_count,
            load_page,
            close_page,
            get_page_width_f,
            get_page_height_f,
            bitmap_create_ex,
            bitmap_fill_rect,
            bitmap_get_buffer,
            bitmap_destroy,
            render_page_bitmap,
            text_load_page,
            text_close_page,
            text_count_chars,
            text_get_unicode,
            text_get_font_size,
            text_get_char_box,
            bookmark_get_first_child,
            bookmark_get_next_sibling,
            bookmark_get_title,
            bookmark_get_dest,
            bookmark_get_action,
            action_get_dest,
            dest_get_dest_page_index,
        })
    }

    fn read_outline(&self, doc: FpdfDocument, parent: FpdfBookmark, depth: u32) -> Vec<OutlineItem> {
        if depth > 8 {
            return Vec::new();
        }
        let mut items = Vec::new();
        unsafe {
            let mut bm = (self.bookmark_get_first_child)(doc, parent);
            let mut guard = 0usize;
            while !bm.is_null() && guard < 256 {
                guard += 1;
                let len = (self.bookmark_get_title)(bm, std::ptr::null_mut(), 0);
                let title = if len >= 2 {
                    let mut buf = vec![0u16; (len as usize) / 2];
                    (self.bookmark_get_title)(bm, buf.as_mut_ptr() as *mut c_void, len);
                    while buf.last() == Some(&0) {
                        buf.pop();
                    }
                    String::from_utf16_lossy(&buf)
                } else {
                    String::new()
                };
                let mut dest = (self.bookmark_get_dest)(doc, bm);
                if dest.is_null() {
                    let action = (self.bookmark_get_action)(bm);
                    if !action.is_null() {
                        dest = (self.action_get_dest)(doc, action);
                    }
                }
                let page_index = if !dest.is_null() {
                    let idx = (self.dest_get_dest_page_index)(doc, dest);
                    if idx >= 0 {
                        Some(idx as u32)
                    } else {
                        None
                    }
                } else {
                    None
                };
                let children = self.read_outline(doc, bm, depth + 1);
                items.push(OutlineItem {
                    title,
                    page_index,
                    children,
                });
                bm = (self.bookmark_get_next_sibling)(doc, bm);
            }
        }
        items
    }

    fn render_page_rgba(
        &self,
        doc: FpdfDocument,
        page_index: u32,
        width: u32,
        height: u32,
        crop: Option<NormalizedRect>,
    ) -> Result<Vec<u8>> {
        let count = unsafe { (self.get_page_count)(doc) } as u32;
        if page_index >= count {
            return Err(PdfError::PageOutOfBounds {
                page: page_index,
                count,
            });
        }
        let width = width.max(1);
        let height = height.max(1);

        unsafe {
            let page = (self.load_page)(doc, page_index as c_int);
            if page.is_null() {
                return Err(PdfError::PageOutOfBounds {
                    page: page_index,
                    count,
                });
            }

            let bmp = (self.bitmap_create_ex)(
                width as c_int,
                height as c_int,
                FPDF_BITMAP_BGRA,
                std::ptr::null_mut(),
                0,
            );
            if bmp.is_null() {
                (self.close_page)(page);
                return Err(PdfError::Extraction("FPDFBitmap_CreateEx failed".into()));
            }

            // Fill with solid white background (ARGB).
            (self.bitmap_fill_rect)(bmp, 0, 0, width as c_int, height as c_int, 0xFFFF_FFFF);

            let (start_x, start_y, size_x, size_y) = match crop {
                Some(r) => {
                    let page_w = (self.get_page_width_f)(page).max(1.0);
                    let page_h = (self.get_page_height_f)(page).max(1.0);
                    let cw = r.width.clamp(0.01, 1.0);
                    let ch = r.height.clamp(0.01, 1.0);
                    let scale = (width as f32 / (cw * page_w)).min(height as f32 / (ch * page_h));
                    let full_w = (page_w * scale).round().max(1.0) as c_int;
                    let full_h = (page_h * scale).round().max(1.0) as c_int;
                    let pad_x = ((width as f32 - cw * full_w as f32) * 0.5).round() as c_int;
                    let pad_y = ((height as f32 - ch * full_h as f32) * 0.5).round() as c_int;
                    let sx = pad_x - (r.x * full_w as f32).round() as c_int;
                    let sy = pad_y - (r.y * full_h as f32).round() as c_int;
                    (sx, sy, full_w, full_h)
                }
                None => (0, 0, width as c_int, height as c_int),
            };

            (self.render_page_bitmap)(
                bmp,
                page,
                start_x,
                start_y,
                size_x,
                size_y,
                0,
                FPDF_ANNOT | FPDF_LCD_TEXT | FPDF_REVERSE_BYTE_ORDER,
            );

            let ptr = (self.bitmap_get_buffer)(bmp) as *const u8;
            let len = (width as usize) * (height as usize) * 4;
            let rgba = if !ptr.is_null() {
                std::slice::from_raw_parts(ptr, len).to_vec()
            } else {
                vec![255u8; len]
            };

            (self.bitmap_destroy)(bmp);
            (self.close_page)(page);
            Ok(rgba)
        }
    }

    fn extract_page_layout(&self, doc: FpdfDocument, page_index: u32) -> Result<PageTextLayout> {
        let count = unsafe { (self.get_page_count)(doc) } as u32;
        if page_index >= count {
            return Err(PdfError::PageOutOfBounds {
                page: page_index,
                count,
            });
        }

        unsafe {
            let page = (self.load_page)(doc, page_index as c_int);
            if page.is_null() {
                return Err(PdfError::PageOutOfBounds {
                    page: page_index,
                    count,
                });
            }
            let page_w = (self.get_page_width_f)(page).max(1.0);
            let page_h = (self.get_page_height_f)(page).max(1.0);
            let text_page = (self.text_load_page)(page);

            let mut chars = Vec::new();
            let mut text = String::new();

            if !text_page.is_null() {
                let n = (self.text_count_chars)(text_page).max(0);
                chars.reserve(n as usize);
                for i in 0..n {
                    let code = (self.text_get_unicode)(text_page, i);
                    let ch = char::from_u32(code).unwrap_or('\u{FFFD}');
                    let font_size_pt = (self.text_get_font_size)(text_page, i) as f32;
                    let (mut left, mut right, mut bottom, mut top) = (0.0, 0.0, 0.0, 0.0);
                    let ok = (self.text_get_char_box)(
                        text_page,
                        i,
                        &mut left,
                        &mut right,
                        &mut bottom,
                        &mut top,
                    );
                    let (nx, ny, nw, nh, outside) = if ok != 0 {
                        let x0 = (left as f32 / page_w).clamp(0.0, 1.0);
                        let x1 = (right as f32 / page_w).clamp(0.0, 1.0);
                        // Convert PDF bottom-left origin to top-left normalized coordinates.
                        let y0 = (1.0 - top as f32 / page_h).clamp(0.0, 1.0);
                        let y1 = (1.0 - bottom as f32 / page_h).clamp(0.0, 1.0);
                        let out = right < 0.0
                            || left > page_w as f64
                            || top < 0.0
                            || bottom > page_h as f64;
                        (x0, y0, (x1 - x0).max(0.0), (y1 - y0).max(0.0), out)
                    } else {
                        (0.0, 0.0, 0.0, 0.0, false)
                    };
                    let is_hidden = outside || (font_size_pt > 0.0 && font_size_pt < 1.0);
                    if !is_hidden && code != 0 {
                        text.push(ch);
                    }
                    chars.push(PageChar {
                        ch,
                        rect: NormalizedRect::new(nx, ny, nw, nh),
                        font_size_pt,
                        is_hidden,
                    });
                }
                (self.text_close_page)(text_page);
            }

            (self.close_page)(page);
            Ok(PageTextLayout {
                page_index,
                text,
                chars,
            })
        }
    }
}

impl Drop for PdfiumFfi {
    fn drop(&mut self) {
        unsafe {
            (self.destroy)();
        }
    }
}

enum ActorJob {
    OpenDocument {
        doc_id: String,
        path: PathBuf,
        reply: mpsc::Sender<Result<DocumentInfo>>,
    },
    RenderTile {
        doc_id: String,
        page_index: u32,
        width: u32,
        height: u32,
        crop: Option<NormalizedRect>,
        reply: mpsc::Sender<Result<RenderedTile>>,
    },
    RenderRegionPng {
        doc_id: String,
        page_index: u32,
        rect: NormalizedRect,
        target_width: u32,
        reply: mpsc::Sender<Result<Vec<u8>>>,
    },
    ExtractTextLayout {
        doc_id: String,
        page_index: u32,
        reply: mpsc::Sender<Result<PageTextLayout>>,
    },
    ProbePage {
        doc_id: String,
        page_index: u32,
        reply: mpsc::Sender<Result<PageProbeMetrics>>,
    },
    CloseDocument {
        doc_id: String,
        reply: mpsc::Sender<Result<()>>,
    },
    Shutdown,
}

struct QueuedJob {
    priority: RequestPriority,
    seq: u64,
    generation: u64,
    job: ActorJob,
}

impl PartialEq for QueuedJob {
    fn eq(&self, other: &Self) -> bool {
        self.priority == other.priority && self.seq == other.seq
    }
}

impl Eq for QueuedJob {}

impl PartialOrd for QueuedJob {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for QueuedJob {
    fn cmp(&self, other: &Self) -> Ordering {
        self.priority
            .cmp(&other.priority)
            .then_with(|| other.seq.cmp(&self.seq))
    }
}

struct SchedulerState {
    queue: BinaryHeap<QueuedJob>,
    stopped: bool,
    next_seq: u64,
}

/// Thread-safe handle to the single-owner PDFium rendering & extraction actor.
#[derive(Clone)]
pub struct PdfEngineHandle {
    state: Arc<(Mutex<SchedulerState>, Condvar)>,
    generation: Arc<AtomicU64>,
}

impl PdfEngineHandle {
    /// Start the dedicated PDFium actor thread using `resolve_pdfium_path_with_hint`.
    pub fn start_with_resource_dir(
        max_cache_entries: usize,
        resource_dir: Option<PathBuf>,
    ) -> Result<Self> {
        let path = resolve_pdfium_path_with_hint(resource_dir.as_deref())?;
        Self::start_with_library_path(path, max_cache_entries)
    }

    /// Start the dedicated PDFium actor thread using `resolve_pdfium_path()`.
    pub fn start(tile_cache_capacity: usize) -> Result<Self> {
        Self::start_with_resource_dir(tile_cache_capacity, None)
    }

    /// Start the dedicated PDFium actor thread with an explicit library path.
    pub fn start_with_library_path(lib_path: PathBuf, tile_cache_capacity: usize) -> Result<Self> {
        let state = Arc::new((
            Mutex::new(SchedulerState {
                queue: BinaryHeap::new(),
                stopped: false,
                next_seq: 0,
            }),
            Condvar::new(),
        ));
        let generation = Arc::new(AtomicU64::new(1));
        let (init_tx, init_rx) = mpsc::channel::<Result<()>>();

        let thread_state = Arc::clone(&state);
        let thread_gen = Arc::clone(&generation);

        thread::Builder::new()
            .name("velix-pdfium-actor".to_string())
            .spawn(move || {
                let ffi = match unsafe { PdfiumFfi::load(&lib_path) } {
                    Ok(f) => {
                        let _ = init_tx.send(Ok(()));
                        f
                    }
                    Err(e) => {
                        let _ = init_tx.send(Err(e));
                        return;
                    }
                };

                let mut docs: HashMap<String, FpdfDocument> = HashMap::new();
                let mut cache = LruTileCache::new(tile_cache_capacity);
                let probe = HybridRoutingProbe::new();

                loop {
                    let item = {
                        let (lock, cvar) = &*thread_state;
                        let mut guard = match lock.lock() {
                            Ok(g) => g,
                            Err(_) => break,
                        };
                        while guard.queue.is_empty() && !guard.stopped {
                            guard = match cvar.wait(guard) {
                                Ok(g) => g,
                                Err(_) => return,
                            };
                        }
                        if guard.stopped && guard.queue.is_empty() {
                            break;
                        }
                        guard.queue.pop()
                    };

                    let Some(item) = item else {
                        continue;
                    };

                    let current_gen = thread_gen.load(AtomicOrdering::Acquire);
                    if item.generation != 0 && item.generation < current_gen {
                        Self::cancel_job(item.job, item.generation);
                        continue;
                    }

                    match item.job {
                        ActorJob::OpenDocument {
                            doc_id,
                            path,
                            reply,
                        } => {
                            let res = Self::handle_open(&ffi, &mut docs, doc_id, path);
                            let _ = reply.send(res);
                        }
                        ActorJob::RenderTile {
                            doc_id,
                            page_index,
                            width,
                            height,
                            crop,
                            reply,
                        } => {
                            let start = Instant::now();
                            let key = TileCacheKey::new(doc_id.clone(), page_index, width, height, crop);
                            if let Some(rgba) = cache.get(&key) {
                                let _ = reply.send(Ok(RenderedTile {
                                    width,
                                    height,
                                    rgba: (*rgba).clone(),
                                    elapsed_ms: start.elapsed().as_secs_f64() * 1000.0,
                                    cache_hit: true,
                                }));
                            } else if let Some(&doc) = docs.get(&doc_id) {
                                let res = ffi
                                    .render_page_rgba(doc, page_index, width, height, crop)
                                    .map(|rgba| {
                                        let cached = cache.insert(key, rgba);
                                        RenderedTile {
                                            width,
                                            height,
                                            rgba: (*cached).clone(),
                                            elapsed_ms: start.elapsed().as_secs_f64() * 1000.0,
                                            cache_hit: false,
                                        }
                                    });
                                let _ = reply.send(res);
                            } else {
                                let _ = reply.send(Err(PdfError::DocumentNotOpen(doc_id)));
                            }
                        }
                        ActorJob::RenderRegionPng {
                            doc_id,
                            page_index,
                            rect,
                            target_width,
                            reply,
                        } => {
                            let res = if let Some(&doc) = docs.get(&doc_id) {
                                let aspect = (rect.height / rect.width.max(1e-4)).clamp(0.1, 10.0);
                                let target_height = ((target_width as f32) * aspect).round().max(1.0) as u32;
                                ffi.render_page_rgba(doc, page_index, target_width, target_height, Some(rect))
                                    .and_then(|rgba| encode_rgba_png(&rgba, target_width, target_height))
                            } else {
                                Err(PdfError::DocumentNotOpen(doc_id))
                            };
                            let _ = reply.send(res);
                        }
                        ActorJob::ExtractTextLayout {
                            doc_id,
                            page_index,
                            reply,
                        } => {
                            let res = if let Some(&doc) = docs.get(&doc_id) {
                                ffi.extract_page_layout(doc, page_index)
                            } else {
                                Err(PdfError::DocumentNotOpen(doc_id))
                            };
                            let _ = reply.send(res);
                        }
                        ActorJob::ProbePage {
                            doc_id,
                            page_index,
                            reply,
                        } => {
                            let res = if let Some(&doc) = docs.get(&doc_id) {
                                ffi.extract_page_layout(doc, page_index).map(|layout| {
                                    let raw: RawPageMetrics = HybridRoutingProbe::measure_chars(
                                        page_index,
                                        layout.chars.iter().map(|c| (c.ch, c.is_hidden)),
                                        0.0,
                                        false,
                                    );
                                    probe.probe_raw(&raw).0
                                })
                            } else {
                                Err(PdfError::DocumentNotOpen(doc_id))
                            };
                            let _ = reply.send(res);
                        }
                        ActorJob::CloseDocument { doc_id, reply } => {
                            if let Some(doc) = docs.remove(&doc_id) {
                                unsafe { (ffi.close_document)(doc) };
                            }
                            let _ = reply.send(Ok(()));
                        }
                        ActorJob::Shutdown => {
                            break;
                        }
                    }
                }

                for (_, doc) in docs.drain() {
                    unsafe { (ffi.close_document)(doc) };
                }
            })
            .map_err(|e| PdfError::LibraryLoad(format!("spawn actor thread: {e}")))?;

        init_rx.recv().map_err(|_| PdfError::ActorStopped)??;

        Ok(Self { state, generation })
    }

    fn handle_open(
        ffi: &PdfiumFfi,
        docs: &mut HashMap<String, FpdfDocument>,
        doc_id: String,
        path: PathBuf,
    ) -> Result<DocumentInfo> {
        let c_path = CString::new(path.to_string_lossy().as_bytes())
            .map_err(|e| PdfError::Extraction(format!("invalid path: {e}")))?;
        let doc = unsafe { (ffi.load_document)(c_path.as_ptr(), std::ptr::null()) };
        if doc.is_null() {
            let code = unsafe { (ffi.get_last_error)() };
            return Err(PdfError::OpenDocument {
                path: path.display().to_string(),
                code,
            });
        }

        let page_count = unsafe { (ffi.get_page_count)(doc) }.max(0) as u32;
        let mut pages = Vec::with_capacity(page_count as usize);
        for i in 0..page_count {
            let page = unsafe { (ffi.load_page)(doc, i as c_int) };
            if !page.is_null() {
                let width_pt = unsafe { (ffi.get_page_width_f)(page) };
                let height_pt = unsafe { (ffi.get_page_height_f)(page) };
                unsafe { (ffi.close_page)(page) };
                pages.push(PageMeta {
                    page_index: i,
                    width_pt,
                    height_pt,
                });
            }
        }
        let outline = ffi.read_outline(doc, std::ptr::null_mut(), 0);

        if let Some(old) = docs.insert(doc_id.clone(), doc) {
            unsafe { (ffi.close_document)(old) };
        }

        Ok(DocumentInfo {
            doc_id,
            file_path: path.display().to_string(),
            page_count,
            pages,
            outline,
        })
    }

    fn cancel_job(job: ActorJob, gen: u64) {
        match job {
            ActorJob::OpenDocument { reply, .. } => {
                let _ = reply.send(Err(PdfError::Cancelled(gen)));
            }
            ActorJob::RenderTile { reply, .. } => {
                let _ = reply.send(Err(PdfError::Cancelled(gen)));
            }
            ActorJob::RenderRegionPng { reply, .. } => {
                let _ = reply.send(Err(PdfError::Cancelled(gen)));
            }
            ActorJob::ExtractTextLayout { reply, .. } => {
                let _ = reply.send(Err(PdfError::Cancelled(gen)));
            }
            ActorJob::ProbePage { reply, .. } => {
                let _ = reply.send(Err(PdfError::Cancelled(gen)));
            }
            ActorJob::CloseDocument { reply, .. } => {
                let _ = reply.send(Err(PdfError::Cancelled(gen)));
            }
            ActorJob::Shutdown => {}
        }
    }

    fn enqueue(&self, priority: RequestPriority, cancellable: bool, job: ActorJob) -> Result<()> {
        let generation = if cancellable {
            self.generation.load(AtomicOrdering::Acquire)
        } else {
            0
        };
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().map_err(|_| PdfError::ActorStopped)?;
        if guard.stopped {
            return Err(PdfError::ActorStopped);
        }
        guard.next_seq += 1;
        let seq = guard.next_seq;
        guard.queue.push(QueuedJob {
            priority,
            seq,
            generation,
            job,
        });
        cvar.notify_one();
        Ok(())
    }

    /// Bump the generation counter to cancel stale queued viewport/prefetch requests.
    pub fn cancel_stale_requests(&self) -> u64 {
        self.generation.fetch_add(1, AtomicOrdering::AcqRel) + 1
    }

    pub fn open_document(&self, doc_id: impl Into<String>, path: impl Into<PathBuf>) -> Result<DocumentInfo> {
        let (tx, rx) = mpsc::channel();
        self.enqueue(
            RequestPriority::ViewportPreview,
            false,
            ActorJob::OpenDocument {
                doc_id: doc_id.into(),
                path: path.into(),
                reply: tx,
            },
        )?;
        rx.recv().map_err(|_| PdfError::ActorStopped)?
    }

    pub fn render_tile(
        &self,
        doc_id: impl Into<String>,
        page_index: u32,
        width: u32,
        height: u32,
        crop: Option<NormalizedRect>,
        priority: RequestPriority,
    ) -> Result<RenderedTile> {
        let (tx, rx) = mpsc::channel();
        self.enqueue(
            priority,
            matches!(priority, RequestPriority::Prefetch | RequestPriority::ViewportTile),
            ActorJob::RenderTile {
                doc_id: doc_id.into(),
                page_index,
                width,
                height,
                crop,
                reply: tx,
            },
        )?;
        rx.recv().map_err(|_| PdfError::ActorStopped)?
    }

    pub fn render_region_png(
        &self,
        doc_id: impl Into<String>,
        page_index: u32,
        rect: NormalizedRect,
        target_width: u32,
    ) -> Result<Vec<u8>> {
        let (tx, rx) = mpsc::channel();
        self.enqueue(
            RequestPriority::ViewportPreview,
            false,
            ActorJob::RenderRegionPng {
                doc_id: doc_id.into(),
                page_index,
                rect,
                target_width,
                reply: tx,
            },
        )?;
        rx.recv().map_err(|_| PdfError::ActorStopped)?
    }

    pub fn extract_text_layout(
        &self,
        doc_id: impl Into<String>,
        page_index: u32,
    ) -> Result<PageTextLayout> {
        let (tx, rx) = mpsc::channel();
        self.enqueue(
            RequestPriority::TextExtract,
            false,
            ActorJob::ExtractTextLayout {
                doc_id: doc_id.into(),
                page_index,
                reply: tx,
            },
        )?;
        rx.recv().map_err(|_| PdfError::ActorStopped)?
    }

    pub fn probe_page(
        &self,
        doc_id: impl Into<String>,
        page_index: u32,
    ) -> Result<PageProbeMetrics> {
        let (tx, rx) = mpsc::channel();
        self.enqueue(
            RequestPriority::PageProbe,
            false,
            ActorJob::ProbePage {
                doc_id: doc_id.into(),
                page_index,
                reply: tx,
            },
        )?;
        rx.recv().map_err(|_| PdfError::ActorStopped)?
    }

    pub fn close_document(&self, doc_id: impl Into<String>) -> Result<()> {
        let (tx, rx) = mpsc::channel();
        self.enqueue(
            RequestPriority::TextExtract,
            false,
            ActorJob::CloseDocument {
                doc_id: doc_id.into(),
                reply: tx,
            },
        )?;
        rx.recv().map_err(|_| PdfError::ActorStopped)?
    }

    pub fn shutdown(&self) {
        let _ = self.enqueue(RequestPriority::ViewportPreview, false, ActorJob::Shutdown);
        if let Ok(mut guard) = self.state.0.lock() {
            guard.stopped = true;
            self.state.1.notify_all();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn resolves_pdfium_from_resource_dir_hint_layouts() {
        let lib_name = platform_pdfium_filename();

        // <resource_dir>/resources/pdfium/<lib>
        let dir1 = tempfile::tempdir().expect("tempdir");
        let p1 = dir1.path().join("resources/pdfium").join(lib_name);
        fs::create_dir_all(p1.parent().unwrap()).expect("mkdir");
        fs::write(&p1, b"stub").expect("write");
        assert_eq!(
            resolve_pdfium_path_with_hint(Some(dir1.path())).expect("resolve"),
            p1
        );

        // <resource_dir>/pdfium/<lib>
        let dir2 = tempfile::tempdir().expect("tempdir");
        let p2 = dir2.path().join("pdfium").join(lib_name);
        fs::create_dir_all(p2.parent().unwrap()).expect("mkdir");
        fs::write(&p2, b"stub").expect("write");
        assert_eq!(
            resolve_pdfium_path_with_hint(Some(dir2.path())).expect("resolve"),
            p2
        );

        // <resource_dir>/<lib>
        let dir3 = tempfile::tempdir().expect("tempdir");
        let p3 = dir3.path().join(lib_name);
        fs::write(&p3, b"stub").expect("write");
        assert_eq!(
            resolve_pdfium_path_with_hint(Some(dir3.path())).expect("resolve"),
            p3
        );
    }
}
