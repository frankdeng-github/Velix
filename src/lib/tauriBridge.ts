import type {
  AnnotationRecord,
  DocumentMeta,
  ExtractionResult,
  ModelPack,
  PinRecord,
  SearchResponse,
  UpdateCheckResult,
  UpdateInstallResult,
  VelixSettings,
  WatchedFolder,
} from '../types/velix';

export const isTauriEnv = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export function toArrayBuffer(raw: ArrayBuffer | Uint8Array | number[]): ArrayBuffer {
  if (raw instanceof ArrayBuffer) return raw;
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

// --- Seeded preview dataset (mirrors DESIGN.md verbatim) ---

export const SAMPLE_DOCS: DocumentMeta[] = [
  {
    doc_hash: '7d4c19a8f2e10b66c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6',
    short_hash: 'b3:7d4c19',
    title: 'FlashAttention-2: Faster Attention with Better Parallelism and Work Partitioning',
    authors: ['Tri Dao'],
    year: 2023,
    page_count: 15,
    notes_count: 6,
    doi: '10.48550/arXiv.2307.08691',
    citekey: 'dao2023flashattention2',
    bibtex: `@article{dao2023flashattention2,\n  title={FlashAttention-2: Faster Attention with Better Parallelism and Work Partitioning},\n  author={Dao, Tri},\n  journal={arXiv preprint arXiv:2307.08691},\n  year={2023}\n}`,
    file_path: '~/Papers/2023/FlashAttention-2.pdf',
    route_summary: 'Clean Native',
    bad_cmap_pages: 0,
    highlights_count: 6,
    formulas_count: 2,
    pins_count: 1,
  },
  {
    doc_hash: '9e2b44c1d8f70a11b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4c7',
    short_hash: 'b3:9e2b44',
    title: '大模型推理显存优化与 KV Cache 量化综述',
    authors: ['陈明远', '林致远'],
    year: 2025,
    page_count: 24,
    notes_count: 9,
    doi: '10.1000/llm-kv-2025.041',
    citekey: 'chen2025kvcache',
    bibtex: `@article{chen2025kvcache,\n  title={大模型推理显存优化与 KV Cache 量化综述},\n  author={陈明远 and 林致远},\n  year={2025}\n}`,
    file_path: '~/Papers/2025/LLM_KV_Cache_Survey.pdf',
    route_summary: '2p Bad CMap → Visual',
    bad_cmap_pages: 2,
    highlights_count: 7,
    formulas_count: 4,
    pins_count: 2,
  },
  {
    doc_hash: '4a1f88d3c9b20e55a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f8',
    short_hash: 'b3:4a1f88',
    title: 'Ring Attention with Blockwise Transformers for Near-Infinite Context',
    authors: ['Hao Liu', 'Matei Zaharia', 'Pieter Abbeel'],
    year: 2023,
    page_count: 12,
    notes_count: 3,
    doi: '10.48550/arXiv.2310.01889',
    citekey: 'liu2023ringattention',
    bibtex: `@article{liu2023ringattention,\n  title={Ring Attention with Blockwise Transformers for Near-Infinite Context},\n  author={Liu, Hao and Zaharia, Matei and Abbeel, Pieter},\n  year={2023}\n}`,
    file_path: '~/Zotero/storage/AB92KF/RingAttention.pdf',
    route_summary: 'Clean Native',
    bad_cmap_pages: 0,
    highlights_count: 3,
    formulas_count: 1,
    pins_count: 0,
  },
  {
    doc_hash: '1c7d55f0e2a40c99d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c1',
    short_hash: 'b3:1c7d55',
    title: 'Efficient Memory Management for Large Language Model Serving with PagedAttention',
    authors: ['Woosuk Kwon', 'Zhuohan Li', 'Siyuan Zhuang', 'Ion Stoica'],
    year: 2023,
    page_count: 16,
    notes_count: 5,
    doi: '10.1145/3600006.3613165',
    citekey: 'kwon2023pagedattention',
    bibtex: `@inproceedings{kwon2023pagedattention,\n  title={Efficient Memory Management for Large Language Model Serving with PagedAttention},\n  author={Kwon, Woosuk and Li, Zhuohan and Zhuang, Siyuan and Stoica, Ion},\n  year={2023}\n}`,
    file_path: '~/Reports/vLLM_PagedAttention.pdf',
    route_summary: 'Clean Native',
    bad_cmap_pages: 0,
    highlights_count: 5,
    formulas_count: 1,
    pins_count: 1,
  },
];

export const SAMPLE_WATCHED_FOLDERS: WatchedFolder[] = [
  { path: '~/Papers', doc_count: 890, read_only: false },
  { path: '~/Zotero/storage', doc_count: 544, read_only: true },
  { path: '~/Reports', doc_count: 48, read_only: false },
];

export const SAMPLE_MODEL_PACKS: ModelPack[] = [
  {
    id: 'rt-doclayout',
    name: 'RT-DocLayout / PP-DocLayoutV3',
    size_label: '33M',
    license: 'Apache-2.0',
    role: 'Layout & reading-order detection',
    installed: false,
  },
  {
    id: 'paddleocr-vl-1.8',
    name: 'PaddleOCR-VL-1.8',
    size_label: '0.9B',
    license: 'Apache-2.0',
    role: 'Dense formula, table & CJK OCR',
    installed: false,
  },
  {
    id: 'glm-ocr',
    name: 'GLM-OCR',
    size_label: '0.9B',
    license: 'MIT',
    role: 'Multilingual document vision OCR',
    installed: false,
  },
  {
    id: 'lightonocr-2',
    name: 'LightOnOCR-2',
    size_label: '1B',
    license: 'Apache-2.0',
    role: 'End-to-end page-to-Markdown',
    installed: false,
  },
  {
    id: 'texo',
    name: 'Texo',
    size_label: '20M',
    license: 'Apache-2.0',
    role: 'Fast cropped equation → LaTeX',
    installed: false,
  },
];

export const SAMPLE_PIN: PinRecord = {
  id: 'pin-fig2',
  doc_hash: SAMPLE_DOCS[0].doc_hash,
  page: 4,
  label: 'Fig. 2',
  rect: { x: 0.12, y: 0.24, width: 0.76, height: 0.22 },
  deep_link: 'velix://open?doc=b3:7d4c19&page=4&rect=72,190,460,174',
};

export const SAMPLE_EXTRACTION: ExtractionResult = {
  markdown: `$$\n\\mathbf{O}_i^{(j)} = \\operatorname{diag}(\\ell_i^{(j)})^{-1} \\tilde{\\mathbf{O}}_i^{(j)}\n$$\n\n[p.7](velix://open?doc=b3:7d4c19&page=7&rect=312,418,214,68)`,
  latex: `\\mathbf{O}_i^{(j)} = \\operatorname{diag}(\\ell_i^{(j)})^{-1} \\tilde{\\mathbf{O}}_i^{(j)}`,
  gfm_table: `| Metric | FlashAttention | FlashAttention-2 |\n| --- | --- | --- |\n| Occupancy | 1× warp split | 2× seq split |\n| Non-matmul FLOPs | 1.0× | 0.62× |\n| Throughput (A100) | 124 TFLOPs/s | 225 TFLOPs/s |`,
  quote: `> We rescale the output only at the very end of the inner loop, reducing non-matmul FLOPs and improving SRAM locality (Figure 2).\n>\n> — [FlashAttention-2, p.7](velix://open?doc=b3:7d4c19&page=7&rect=312,418,214,68)`,
  kind: 'Formula',
  tier: 'Native',
  engine_label: 'Native / PaddleOCR-VL-1.8',
  elapsed_ms: 380,
  deep_link: 'velix://open?doc=b3:7d4c19&page=7&rect=312,418,214,68',
  rect_label: '214 × 68 pt · Eq',
};

export const SAMPLE_ANNOTATIONS: AnnotationRecord[] = [
  {
    id: 'ann-1',
    doc_hash: SAMPLE_DOCS[0].doc_hash,
    page: 7,
    kind: 'Highlight',
    color: 'Ochre',
    rect: { x: 0.08, y: 0.32, width: 0.39, height: 0.04 },
    text: 'As illustrated in Figure 2, partitioning along the sequence length dimension increases warp occupancy.',
    deep_link: 'velix://open?doc=b3:7d4c19&page=7&rect=48,254,236,32',
    updated_at: '2026-12-19T09:12:00Z',
  },
  {
    id: 'ann-2',
    doc_hash: SAMPLE_DOCS[0].doc_hash,
    page: 7,
    kind: 'FormulaExtract',
    color: 'Terracotta',
    rect: { x: 0.52, y: 0.52, width: 0.36, height: 0.09 },
    text: SAMPLE_EXTRACTION.latex ?? '',
    deep_link: SAMPLE_EXTRACTION.deep_link,
    updated_at: '2026-12-19T09:18:00Z',
  },
];

export const DEFAULT_UPDATE_ENDPOINT =
  'https://api.github.com/repos/frankdeng-github/Velix/releases/latest';
const LEGACY_FORGEJO_ENDPOINT =
  'http://127.0.0.1:13000/api/v1/repos/frank/Velix/releases/latest';

export const DEFAULT_SETTINGS: VelixSettings = {
  theme: 'light',
  language: 'zh-CN',
  auto_crop: true,
  byok_endpoint: 'https://api.openai.com/v1',
  byok_model: 'gpt-4o-mini',
  byok_api_key: '',
  obsidian_export_dir: '~/Obsidian/Literature',
  auto_check_updates: true,
  update_endpoint: DEFAULT_UPDATE_ENDPOINT,
  skipped_version: null,
};

export function buildObsidianPreview(doc: DocumentMeta, annotations: AnnotationRecord[]): string {
  const authorList = doc.authors.map((a) => `  - "${a}"`).join('\n');
  const noteLines = annotations
    .filter((a) => a.doc_hash === doc.doc_hash)
    .map((a) =>
      a.kind === 'FormulaExtract'
        ? `### p.${a.page} · Formula\n$$\n${a.text}\n$$\n[p.${a.page}](${a.deep_link})`
        : `### p.${a.page} · Highlight\n> ${a.text}\n[p.${a.page}](${a.deep_link})`
    )
    .join('\n\n');

  return `---
title: "${doc.title}"
authors:
${authorList}
year: ${doc.year}
citekey: ${doc.citekey ?? 'unknown'}
doi: "${doc.doi ?? ''}"
doc_hash: ${doc.short_hash}
---

## Excerpts (${doc.highlights_count} highlights · ${doc.formulas_count} formulas · ${doc.pins_count} pins)

${noteLines || '_No excerpts yet._'}
`;
}

export async function listVaultDocs(): Promise<DocumentMeta[]> {
  if (isTauriEnv()) {
    return invokeTauri<DocumentMeta[]>('list_vault_docs');
  }
  return SAMPLE_DOCS;
}

export async function searchLibrary(query: string, notesOnly = false): Promise<SearchResponse> {
  if (isTauriEnv()) {
    const raw = await invokeTauri<{
      hits: RawRustSearchHit[];
      total_hits?: number;
      total_docs?: number;
      elapsed_ms: number;
    }>('search_library', { query, notesOnly });
    const hits = raw.hits.map(normalizeSearchHit);
    return {
      query,
      hits,
      total_hits: raw.total_hits ?? hits.length,
      total_docs: raw.total_docs ?? 0,
      elapsed_ms: raw.elapsed_ms,
    };
  }
  const q = query.trim().toLowerCase();
  const baseHits = SAMPLE_DOCS.flatMap((doc) => {
    const snippet =
      doc.short_hash === 'b3:7d4c19'
        ? 'Tiling Q, K, V blocks into SRAM avoids HBM round-trips and reduces non-matmul FLOPs by deferring output rescaling (Figure 2).'
        : doc.short_hash === 'b3:9e2b44'
          ? '针对长序列推理中的 SRAM 显存分块与 KV Cache 分组量化策略进行对比分析。'
          : doc.short_hash === 'b3:4a1f88'
            ? 'NOTE: Blockwise attention overlaps communication with compute across devices for near-infinite context windows.'
            : 'Virtual memory paging for KV cache blocks eliminates external fragmentation during continuous batching.';
    return [
      {
        doc_hash: doc.doc_hash,
        short_hash: doc.short_hash,
        title: doc.title,
        authors: doc.authors,
        year: doc.year,
        page: doc.short_hash === 'b3:9e2b44' ? 12 : 7,
        kind: (doc.short_hash === 'b3:4a1f88' ? 'note' : 'text') as 'text' | 'note' | 'formula' | 'table',
        snippet,
        deep_link: `velix://open?doc=${doc.short_hash}&page=${doc.short_hash === 'b3:9e2b44' ? 12 : 7}`,
        score: doc.short_hash === 'b3:7d4c19' ? 0.98 : 0.84,
      },
    ];
  });

  const filtered = baseHits.filter((hit) => {
    if (notesOnly && hit.kind !== 'note') return false;
    if (!q) return true;
    const hay = `${hit.title} ${hit.authors.join(' ')} ${hit.snippet} ${hit.year}`.toLowerCase();
    return q.split(/\s+/).some((tok) => hay.includes(tok));
  });

  return {
    query,
    hits: filtered,
    total_hits: filtered.length === 4 && !notesOnly && !q ? 23 : filtered.length,
    total_docs: 1482,
    elapsed_ms: 14,
  };
}

export interface RawRustModelPack {
  id: string;
  name?: string;
  display_name?: string;
  size_label: string;
  license: string;
  role?: string;
  installed?: boolean;
}

export function normalizeModelPackFromRust(raw: RawRustModelPack): ModelPack {
  return {
    id: raw.id,
    name: raw.name ?? raw.display_name ?? raw.id,
    size_label: raw.size_label,
    license: raw.license === 'MIT' ? 'MIT' : 'Apache-2.0',
    role: raw.role ?? '',
    installed: Boolean(raw.installed),
  };
}

export async function listModelPacks(): Promise<ModelPack[]> {
  if (isTauriEnv()) {
    const raw = await invokeTauri<RawRustModelPack[]>('list_model_packs');
    return raw.map(normalizeModelPackFromRust);
  }
  return SAMPLE_MODEL_PACKS;
}

export async function downloadModelPack(packId: string): Promise<ModelPack> {
  if (isTauriEnv()) {
    return invokeTauri<ModelPack>('download_model_pack', { packId });
  }
  const found = SAMPLE_MODEL_PACKS.find((p) => p.id === packId);
  if (!found) throw new Error(`Unknown model pack: ${packId}`);
  return { ...found, installed: true, progress: 100 };
}

export async function getSettings(): Promise<VelixSettings> {
  if (isTauriEnv()) {
    const raw = await invokeTauri<RawRustSettings>('get_settings');
    return normalizeSettingsFromRust(raw);
  }
  try {
    const raw = localStorage.getItem('velix.settings');
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SETTINGS;
}

export async function saveSettings(settings: VelixSettings): Promise<void> {
  if (isTauriEnv()) {
    return invokeTauri<void>('save_settings', {
      settings: serializeSettingsForRust(settings),
    });
  }
  try {
    localStorage.setItem('velix.settings', JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export interface RawOutlineItem {
  title: string;
  page_index: number | null;
  children: RawOutlineItem[];
}

export interface FlatOutlineItem {
  title: string;
  page: number;
  level: number;
}

export function flattenOutline(items: RawOutlineItem[], level = 1): FlatOutlineItem[] {
  const out: FlatOutlineItem[] = [];
  for (const item of items) {
    const childFlat = item.children?.length ? flattenOutline(item.children, level + 1) : [];
    const resolvedPage =
      typeof item.page_index === 'number' && item.page_index >= 0
        ? item.page_index + 1
        : childFlat[0]?.page;
    if (resolvedPage !== undefined) {
      out.push({
        title: item.title,
        page: resolvedPage,
        level,
      });
    }
    if (childFlat.length > 0) {
      out.push(...childFlat);
    }
  }
  return out;
}

export interface PdfDocInfo {
  doc_id: string;
  file_path: string;
  page_count: number;
  pages: { page_index: number; width_pt: number; height_pt: number }[];
  outline: RawOutlineItem[];
}

export async function getDocInfo(docHash: string): Promise<PdfDocInfo | null> {
  if (!isTauriEnv()) return null;
  return invokeTauri<PdfDocInfo>('get_doc_info', { docHash });
}

export async function renderRegionPreviewUrl(
  docHash: string,
  page: number,
  rect: { x: number; y: number; width: number; height: number },
  maxDim = 512
): Promise<string | null> {
  const png = await renderRegionPreview(docHash, page, rect, maxDim);
  if (!png || png.byteLength === 0) return null;
  const copy = new Uint8Array(png.byteLength);
  copy.set(png);
  const blob = new Blob([copy.buffer], { type: 'image/png' });
  return typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
    ? URL.createObjectURL(blob)
    : null;
}

export async function extractRegionMarkdown(
  docHash: string,
  page: number,
  rectLabel: string,
  rect: { x: number; y: number; width: number; height: number } = {
    x: 0.52,
    y: 0.52,
    width: 0.36,
    height: 0.09,
  }
): Promise<ExtractionResult> {
  if (isTauriEnv()) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const raw = await invokeTauri<{
      content: string;
      kind?: string;
      tier?: string;
      page_index?: number;
    }>('extract_region_markdown', {
      docHash,
      page,
      rect,
    });
    const elapsed_ms = Math.max(
      1,
      Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)
    );
    const deepLink = `velix://open?doc=b3:${docHash.slice(0, 6)}&page=${page}`;
    return {
      markdown: raw.content,
      quote: raw.content,
      kind: 'Text',
      tier: 'Native',
      engine_label: raw.tier ?? 'Native',
      elapsed_ms,
      deep_link: deepLink,
      rect_label: rectLabel,
    };
  }
  return { ...SAMPLE_EXTRACTION, rect_label: rectLabel };
}

export async function openPdf(path: string): Promise<DocumentMeta> {
  if (isTauriEnv()) {
    return invokeTauri<DocumentMeta>('open_pdf', { path });
  }
  const existing = SAMPLE_DOCS[0];
  return {
    ...existing,
    file_path: path,
    title: path.split('/').pop()?.replace(/\.pdf$/i, '') || existing.title,
  };
}

export interface RawRustSearchHit {
  doc_hash: string;
  title: string;
  authors: string | string[];
  year: number;
  page_index: number;
  kind: 'text' | 'note' | 'formula' | 'table';
  snippet: string;
  score: number;
}

export interface RawRustSettings {
  theme: string;
  language?: string | null;
  auto_crop_default: boolean;
  byok_endpoint?: string | null;
  byok_model?: string | null;
  byok_api_key?: string | null;
  obsidian_export_folder?: string | null;
  auto_check_updates?: boolean;
  update_endpoint?: string | null;
  skipped_version?: string | null;
}

export function normalizeSearchHit(raw: RawRustSearchHit) {
  const authors = Array.isArray(raw.authors)
    ? raw.authors
    : raw.authors
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  const page = raw.page_index + 1;
  const short_hash = `b3:${raw.doc_hash.slice(0, 6)}`;
  return {
    doc_hash: raw.doc_hash,
    short_hash,
    title: raw.title,
    authors,
    year: raw.year,
    page,
    kind: raw.kind,
    snippet: raw.snippet,
    deep_link: `velix://open?doc=${short_hash}&page=${page}`,
    score: raw.score,
  };
}

export function normalizeSettingsFromRust(raw: RawRustSettings): VelixSettings {
  const theme =
    raw.theme === 'paper' || raw.theme === 'light'
      ? 'light'
      : raw.theme === 'optical'
        ? 'optical'
        : 'dark';
  const language: VelixSettings['language'] =
    raw.language === 'zh-en' || raw.language === 'en' || raw.language === 'zh-CN'
      ? raw.language
      : 'zh-CN';
  return {
    theme,
    language,
    auto_crop: raw.auto_crop_default,
    byok_endpoint: raw.byok_endpoint ?? DEFAULT_SETTINGS.byok_endpoint,
    byok_model: raw.byok_model ?? DEFAULT_SETTINGS.byok_model,
    byok_api_key: raw.byok_api_key ?? '',
    obsidian_export_dir: raw.obsidian_export_folder ?? DEFAULT_SETTINGS.obsidian_export_dir,
    auto_check_updates: raw.auto_check_updates ?? DEFAULT_SETTINGS.auto_check_updates,
    update_endpoint:
      !raw.update_endpoint || raw.update_endpoint.trim() === LEGACY_FORGEJO_ENDPOINT
        ? DEFAULT_UPDATE_ENDPOINT
        : raw.update_endpoint,
    skipped_version: raw.skipped_version ?? null,
  };
}

export function serializeSettingsForRust(settings: VelixSettings): RawRustSettings {
  return {
    theme: settings.theme === 'light' ? 'paper' : settings.theme,
    language: settings.language,
    auto_crop_default: settings.auto_crop,
    byok_endpoint: settings.byok_endpoint || null,
    byok_model: settings.byok_model || null,
    byok_api_key: settings.byok_api_key || null,
    obsidian_export_folder: settings.obsidian_export_dir || null,
    auto_check_updates: settings.auto_check_updates ?? true,
    update_endpoint: settings.update_endpoint || DEFAULT_SETTINGS.update_endpoint,
    skipped_version: settings.skipped_version ?? null,
  };
}

export async function getPageTile(
  docHash: string,
  page: number,
  width: number,
  height: number,
  autoCrop = false
): Promise<ArrayBuffer | Uint8Array | number[] | null> {
  if (!isTauriEnv()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<ArrayBuffer | Uint8Array | number[]>('get_page_tile', {
    docHash,
    page,
    width,
    height,
    autoCrop,
  });
}

export async function renderRegionPreview(
  docHash: string,
  page: number,
  rect: { x: number; y: number; width: number; height: number },
  maxDim = 512
): Promise<Uint8Array | null> {
  if (!isTauriEnv()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  const raw = await invoke<ArrayBuffer | Uint8Array | number[]>('render_region_preview', {
    docHash,
    page,
    rect,
    maxDim,
  });
  return raw instanceof Uint8Array
    ? raw
    : raw instanceof ArrayBuffer
      ? new Uint8Array(raw)
      : new Uint8Array(raw);
}

export async function addWatchedFolder(
  path: string,
  readOnly = false
): Promise<WatchedFolder> {
  if (isTauriEnv()) {
    return invokeTauri<WatchedFolder>('add_watched_folder', { path, readOnly });
  }
  return { path, doc_count: 0, read_only: readOnly };
}

export async function removeWatchedFolder(path: string): Promise<string> {
  if (isTauriEnv()) {
    return invokeTauri<string>('remove_watched_folder', { path });
  }
  return path;
}

export async function createDesktopShortcut(): Promise<string> {
  if (isTauriEnv()) {
    return invokeTauri<string>('create_desktop_shortcut');
  }
  return '~/Desktop/Velix.desktop';
}

export async function pickPdfFile(): Promise<string | null> {
  if (!isTauriEnv()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({
    multiple: false,
    directory: false,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

export async function pickFolder(): Promise<string | null> {
  if (!isTauriEnv()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({ multiple: false, directory: true });
  return typeof selected === 'string' ? selected : null;
}

export async function getStartupPdfPath(): Promise<string | null> {
  if (!isTauriEnv()) return null;
  return invokeTauri<string | null>('get_startup_pdf_path');
}

export async function getAppVersion(): Promise<string> {
  if (!isTauriEnv()) return '0.1.0';
  return invokeTauri<string>('get_app_version');
}

export async function checkForUpdates(
  force = false,
  endpoint?: string
): Promise<UpdateCheckResult> {
  if (!isTauriEnv()) {
    return {
      has_update: false,
      skipped: false,
      current_version: '0.1.0',
    };
  }
  return invokeTauri<UpdateCheckResult>('check_for_updates', {
    force,
    endpoint: endpoint?.trim() ? endpoint.trim() : null,
  });
}

export async function installUpdate(
  downloadUrl?: string | null,
  releaseUrl?: string | null,
  assetName?: string | null
): Promise<UpdateInstallResult> {
  if (!isTauriEnv()) {
    return {
      launched: false,
      method: 'browser',
      message: 'Desktop installer is only available in the Tauri app.',
    };
  }
  return invokeTauri<UpdateInstallResult>('install_update', {
    downloadUrl: downloadUrl ?? null,
    releaseUrl: releaseUrl ?? null,
    assetName: assetName ?? null,
  });
}
