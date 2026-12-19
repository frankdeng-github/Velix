export type ThemeMode = 'light' | 'dark' | 'optical';
export type LanguageMode = 'zh-CN' | 'zh-en' | 'en';
export type ViewMode = 'welcome' | 'reader' | 'vault';

export type PageRouteClass =
  | 'CleanNative'
  | 'HybridEnhanced'
  | 'BadCMap'
  | 'ScannedImage';

export type ExtractionTier = 'Native' | 'ByokVision' | 'LocalVlm';
export type ExtractionKind = 'Text' | 'Formula' | 'Table' | 'Figure';
export type HighlightColor = 'Ochre' | 'Terracotta' | 'Indigo' | 'Eucalyptus';
export type AnnotationKind =
  | 'Highlight'
  | 'Note'
  | 'FormulaExtract'
  | 'TableExtract'
  | 'RegionPin';

export interface NormalizedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DocumentMeta {
  doc_hash: string;
  short_hash: string;
  title: string;
  authors: string[];
  year: number;
  page_count: number;
  notes_count: number;
  doi?: string;
  citekey?: string;
  bibtex?: string;
  file_path: string;
  route_summary: string;
  bad_cmap_pages: number;
  highlights_count: number;
  formulas_count: number;
  pins_count: number;
}

export interface AnnotationRecord {
  id: string;
  doc_hash: string;
  page: number;
  kind: AnnotationKind;
  color: HighlightColor;
  rect: NormalizedRect;
  text: string;
  note?: string;
  deep_link: string;
  updated_at: string;
}

export interface PinRecord {
  id: string;
  doc_hash: string;
  page: number;
  label: string;
  rect: NormalizedRect;
  deep_link: string;
}

export interface ExtractionResult {
  markdown: string;
  latex?: string;
  gfm_table?: string;
  quote?: string;
  kind: ExtractionKind;
  tier: ExtractionTier;
  engine_label: string;
  elapsed_ms: number;
  deep_link: string;
  rect_label: string;
  warning?: string;
}

export interface SearchHit {
  doc_hash: string;
  short_hash: string;
  title: string;
  authors: string[];
  year: number;
  page: number;
  kind: 'text' | 'note' | 'formula' | 'table';
  snippet: string;
  deep_link: string;
  score: number;
}

export interface SearchResponse {
  query: string;
  hits: SearchHit[];
  total_hits: number;
  total_docs: number;
  elapsed_ms: number;
}

export interface WatchedFolder {
  path: string;
  doc_count: number;
  read_only: boolean;
}

export interface ModelPack {
  id: string;
  name: string;
  size_label: string;
  license: 'Apache-2.0' | 'MIT';
  role: string;
  installed: boolean;
  progress?: number;
}

export interface VelixSettings {
  theme: ThemeMode;
  language: LanguageMode;
  auto_crop: boolean;
  byok_endpoint: string;
  byok_model: string;
  byok_api_key: string;
  obsidian_export_dir: string;
  auto_check_updates?: boolean;
  update_endpoint?: string;
  skipped_version?: string | null;
}

export interface UpdateCheckResult {
  has_update: boolean;
  skipped: boolean;
  current_version: string;
  latest_version?: string | null;
  release_name?: string | null;
  release_notes?: string | null;
  published_at?: string | null;
  release_url?: string | null;
  download_url?: string | null;
  asset_name?: string | null;
  error?: string | null;
}

export interface UpdateInstallResult {
  launched: boolean;
  method: string;
  message: string;
  fallback_command?: string | null;
  downloaded_path?: string | null;
  file_path?: string | null;
}

export interface TileFrame {
  width: number;
  height: number;
  elapsed_us: number;
  rgba: Uint8Array;
}
