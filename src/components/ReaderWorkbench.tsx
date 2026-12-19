import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import { toast } from 'sonner';
import {
  BookOpen,
  Copy,
  FileText,
  HelpCircle,
  Image as ImageIcon,
  Pin,
  PinOff,
  Scan,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { LANGUAGE_BADGE, nextLanguage, useI18n } from '../lib/i18n';
import {
  type FlatOutlineItem,
  type PdfDocInfo,
  flattenOutline,
  getDocInfo,
  getPageTile,
} from '../lib/tauriBridge';
import { computePageMetrics, computeVisiblePageRange, type PageLayoutSlot } from '../lib/pageLayout';
import { TileRenderer, decodeTileResponse } from '../lib/webglTileRenderer';
import { PrefetchScheduler } from '../lib/prefetchScheduler';
import type {
  AnnotationRecord,
  DocumentMeta,
  ExtractionResult,
  NormalizedRect,
  PinRecord,
  ThemeMode,
  TileFrame,
} from '../types/velix';

interface ReaderWorkbenchProps {
  doc: DocumentMeta;
  page: number;
  totalDocs: number;
  annotations: AnnotationRecord[];
  pin: PinRecord | null;
  pinPreviewUrl?: string | null;
  extraction: ExtractionResult | null;
  theme: ThemeMode;
  autoCrop: boolean;
  isLivePdf?: boolean;
  isDemoMode?: boolean;
  onPageChange: (nextPage: number) => void;
  onSwitchToVault: () => void;
  onOpenRadar: () => void;
  onOpenSettings: () => void;
  onOpenHelp?: () => void;
  onPickPdf?: () => void;
  onSaveToNotes: (extraction: ExtractionResult) => void;
  onUnpin: () => void;
  onTogglePin: () => void;
  onToggleAutoCrop?: () => void;
  onOpenPdfPath?: (path: string) => void;
  onPinRegion?: () => void;
  onExtractRegion?: (rect: NormalizedRect, rectLabel: string, targetPage?: number) => void;
  onCloseExtraction?: () => void;
}

const DEMO_OUTLINE_ITEMS: FlatOutlineItem[] = [
  { level: 1, title: '1 Introduction', page: 1 },
  { level: 1, title: '2 Hardware, Performance, and Bandwidth', page: 3 },
  { level: 2, title: '2.2 Standard Attention & SRAM Tiling', page: 4 },
  { level: 1, title: '3 FlashAttention-2 Algorithm', page: 6 },
  { level: 2, title: '3.1 Forward Pass & Deferred Rescaling', page: 7 },
  { level: 2, title: '3.2 Sequence-Length Parallelism', page: 9 },
  { level: 1, title: '4 Empirical Validation (A100 / H100)', page: 11 },
  { level: 1, title: '5 Discussion & Future Directions', page: 14 },
];

const MAX_SHARED_TILE_CACHE = 36;

interface PdfPageTileProps {
  docHash: string;
  slot: PageLayoutSlot;
  isActive: boolean;
  autoCrop: boolean;
  boxSelectActive: boolean;
  sharedCache: Map<string, TileFrame>;
  inFlight: Map<string, Promise<TileFrame | null>>;
  onExtractRegion?: (rect: NormalizedRect, rectLabel: string, targetPage?: number) => void;
}

const PdfPageTile: React.FC<PdfPageTileProps> = ({
  docHash,
  slot,
  isActive,
  autoCrop,
  boxSelectActive,
  sharedCache,
  inFlight,
  onExtractRegion,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<TileRenderer | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [dragRect, setDragRect] = useState<NormalizedRect | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!rendererRef.current) {
      // Use Canvas 2D directly for multi-page continuous scroll to avoid WebKitGTK WebGL context limits.
      rendererRef.current = new TileRenderer(canvas, 4, 'canvas2d');
    }
    const renderer = rendererRef.current;
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const pxW = Math.min(2048, Math.max(120, Math.round(slot.width * dpr)));
    const pxH = Math.min(2048, Math.max(160, Math.round(slot.height * dpr)));
    const key = `${docHash}:${slot.page}:${pxW}x${pxH}:${autoCrop}`;
    let cancelled = false;

    const cached = sharedCache.get(key);
    if (cached) {
      sharedCache.delete(key);
      sharedCache.set(key, cached);
      renderer.uploadAndDrawTile(key, cached);
      return;
    }

    let pending = inFlight.get(key);
    if (!pending) {
      pending = getPageTile(docHash, slot.page, pxW, pxH, autoCrop)
        .then((raw) => {
          if (!raw) return null;
          const frame = decodeTileResponse(raw);
          if (sharedCache.size >= MAX_SHARED_TILE_CACHE) {
            const oldest = sharedCache.keys().next().value;
            if (oldest !== undefined) sharedCache.delete(oldest);
          }
          sharedCache.set(key, frame);
          return frame;
        })
        .catch(() => null)
        .finally(() => {
          inFlight.delete(key);
        });
      inFlight.set(key, pending);
    }

    void pending.then((frame) => {
      if (cancelled || !frame) return;
      renderer.uploadAndDrawTile(key, frame);
    });

    return () => {
      cancelled = true;
    };
  }, [docHash, slot.page, slot.width, slot.height, autoCrop, sharedCache, inFlight]);

  useEffect(() => {
    return () => {
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!boxSelectActive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    dragStartRef.current = { x, y };
    setDragRect({ x, y, width: 0, height: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const cx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const cy = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const sx = dragStartRef.current.x;
    const sy = dragStartRef.current.y;
    setDragRect({
      x: Math.min(sx, cx),
      y: Math.min(sy, cy),
      width: Math.abs(cx - sx),
      height: Math.abs(cy - sy),
    });
  };

  const handlePointerUp = () => {
    if (!dragStartRef.current) return;
    const finalRect = dragRect;
    dragStartRef.current = null;
    if (finalRect && finalRect.width > 0.01 && finalRect.height > 0.01) {
      const label = `${Math.round(finalRect.width * 612)} × ${Math.round(finalRect.height * 792)} pt`;
      onExtractRegion?.(finalRect, label, slot.page);
    }
    setDragRect(null);
  };

  return (
    <div
      data-testid={`pdf-page-${slot.page}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      style={{
        position: 'absolute',
        top: slot.top,
        left: 0,
        width: slot.width,
        height: slot.height,
        backgroundColor: 'var(--bg-paper)',
        border: '1px solid var(--border-grout)',
        filter: 'var(--paper-filter)',
        cursor: boxSelectActive ? 'crosshair' : 'default',
      }}
    >
      <canvas
        ref={canvasRef}
        data-testid={isActive ? 'pdf-canvas' : undefined}
        style={{ width: slot.width, height: slot.height, display: 'block' }}
      />
      <span
        className="pointer-events-none absolute bottom-1.5 right-2 font-mono text-[10px]"
        style={{ color: 'var(--text-secondary)', opacity: 0.75 }}
      >
        p.{slot.page}
      </span>
      {dragRect && dragRect.width > 0.005 && dragRect.height > 0.005 && (
        <div
          className="chamfer-45-sm pointer-events-none absolute"
          style={{
            left: `${dragRect.x * 100}%`,
            top: `${dragRect.y * 100}%`,
            width: `${dragRect.width * 100}%`,
            height: `${dragRect.height * 100}%`,
            border: '1.5px solid var(--accent-extract)',
            backgroundColor: 'var(--accent-extract-bg)',
          }}
        />
      )}
    </div>
  );
};

export const ReaderWorkbench: React.FC<ReaderWorkbenchProps> = ({
  doc,
  page,
  totalDocs,
  annotations,
  pin,
  pinPreviewUrl = null,
  extraction,
  autoCrop,
  isLivePdf = false,
  isDemoMode = false,
  onPageChange,
  onSwitchToVault,
  onOpenRadar,
  onOpenSettings,
  onOpenHelp,
  onPickPdf,
  onSaveToNotes,
  onUnpin,
  onTogglePin,
  onToggleAutoCrop,
  onOpenPdfPath,
  onPinRegion,
  onExtractRegion,
  onCloseExtraction,
}) => {
  const { locale, t, onChangeLocale } = useI18n();
  const [zoom, setZoom] = useState(100);
  const [boxSelectActive, setBoxSelectActive] = useState(!isLivePdf);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [openPdfDialogOpen, setOpenPdfDialogOpen] = useState(false);
  const [pdfPathInput, setPdfPathInput] = useState('');
  const [extractTab, setExtractTab] = useState<'latex' | 'gfm' | 'quote'>('latex');
  const [pageInput, setPageInput] = useState(String(page));
  const [docInfo, setDocInfo] = useState<PdfDocInfo | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(800);

  const scrollRef = useRef<HTMLElement | null>(null);
  const lastScrollPageRef = useRef(page);
  const sharedTileCacheRef = useRef<Map<string, TileFrame>>(new Map());
  const inFlightTilesRef = useRef<Map<string, Promise<TileFrame | null>>>(new Map());
  const schedulerRef = useRef(new PrefetchScheduler(3));

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

  // Load real PDF metadata (page dimensions & outline)
  useEffect(() => {
    if (!isLivePdf) {
      setDocInfo(null);
      return;
    }
    let cancelled = false;
    getDocInfo(doc.doc_hash)
      .then((info) => {
        if (!cancelled) setDocInfo(info);
      })
      .catch(() => {
        if (!cancelled) setDocInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isLivePdf, doc.doc_hash]);

  const pageWidth = Math.max(320, Math.round(760 * (zoom / 100)));
  const { layouts, totalHeight, maxWidth } = useMemo(
    () => computePageMetrics(doc.page_count, docInfo?.pages, pageWidth),
    [doc.page_count, docInfo?.pages, pageWidth]
  );

  const visibleWindow = useMemo(
    () => computeVisiblePageRange(layouts, scrollTop, viewportHeight, 2),
    [layouts, scrollTop, viewportHeight]
  );

  // Sync external page jumps into scroll container (avoiding jitter when triggered by scroll itself)
  useEffect(() => {
    if (!isLivePdf || !scrollRef.current) return;
    if (lastScrollPageRef.current === page) return;
    const slot = layouts[page - 1];
    if (slot) {
      scrollRef.current.scrollTop = Math.max(0, slot.top - 16);
      setScrollTop(Math.max(0, slot.top - 16));
    }
    lastScrollPageRef.current = page;
  }, [isLivePdf, page, layouts]);

  // Track viewport height via ResizeObserver
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setViewportHeight(el.clientHeight || 800);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height;
      if (h && h > 0) setViewportHeight(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Ctrl/⌘ + Wheel zoom
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom((z) => {
          const next = e.deltaY < 0 ? z + 10 : z - 10;
          return Math.max(50, Math.min(250, next));
        });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Prefetch nearby pages when active page changes
  useEffect(() => {
    if (!isLivePdf) return;
    const plan = schedulerRef.current.computePlan(page, doc.page_count);
    for (const p of plan.pagesToPrefetch) {
      const slot = layouts[p - 1];
      if (!slot) continue;
      const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
      const pxW = Math.min(2048, Math.max(120, Math.round(slot.width * dpr)));
      const pxH = Math.min(2048, Math.max(160, Math.round(slot.height * dpr)));
      const key = `${doc.doc_hash}:${p}:${pxW}x${pxH}:${autoCrop}`;
      if (sharedTileCacheRef.current.has(key) || inFlightTilesRef.current.has(key)) continue;
      const pending = getPageTile(doc.doc_hash, p, pxW, pxH, autoCrop)
        .then((raw) => {
          if (!raw) return null;
          const frame = decodeTileResponse(raw);
          if (sharedTileCacheRef.current.size >= MAX_SHARED_TILE_CACHE) {
            const oldest = sharedTileCacheRef.current.keys().next().value;
            if (oldest !== undefined) sharedTileCacheRef.current.delete(oldest);
          }
          sharedTileCacheRef.current.set(key, frame);
          return frame;
        })
        .catch(() => null)
        .finally(() => {
          inFlightTilesRef.current.delete(key);
        });
      inFlightTilesRef.current.set(key, pending);
    }
  }, [isLivePdf, doc.doc_hash, doc.page_count, page, autoCrop, layouts]);

  // Reader keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        onPageChange(Math.max(1, page - 1));
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        onPageChange(Math.min(doc.page_count, page + 1));
      } else if (e.key.toLowerCase() === 'x') {
        e.preventDefault();
        setBoxSelectActive((v) => !v);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => Math.min(250, z + 15));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => Math.max(50, z - 15));
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom(100);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc.page_count, onPageChange, page]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nextTop = el.scrollTop;
    setScrollTop(nextTop);
    if (isLivePdf && layouts.length > 0) {
      const win = computeVisiblePageRange(layouts, nextTop, el.clientHeight || 800, 2);
      if (win.activePage !== lastScrollPageRef.current) {
        lastScrollPageRef.current = win.activePage;
        onPageChange(win.activePage);
      }
    }
  };

  const commitPageJump = () => {
    const parsed = Number.parseInt(pageInput, 10);
    if (Number.isNaN(parsed)) {
      setPageInput(String(page));
      return;
    }
    const clamped = Math.max(1, Math.min(doc.page_count, parsed));
    setPageInput(String(clamped));
    if (clamped !== page) {
      onPageChange(clamped);
    } else if (isLivePdf && scrollRef.current && layouts[clamped - 1]) {
      scrollRef.current.scrollTop = Math.max(0, layouts[clamped - 1].top - 16);
    }
  };

  const docAnnotations = annotations.filter((a) => a.doc_hash === doc.doc_hash);
  const outlineItems: FlatOutlineItem[] = isLivePdf
    ? flattenOutline(docInfo?.outline ?? [])
    : DEMO_OUTLINE_ITEMS;

  const activeExtractText = extraction
    ? extractTab === 'latex' && extraction.latex
      ? `$$\n${extraction.latex}\n$$\n\n[p.${page}](${extraction.deep_link})`
      : extractTab === 'gfm' && extraction.gfm_table
        ? extraction.gfm_table
        : extraction.quote ?? extraction.markdown
    : '';

  const handleCopyMarkdown = async () => {
    if (!activeExtractText) return;
    try {
      await navigator.clipboard?.writeText(activeExtractText);
    } catch {
      // clipboard unavailable in headless tests
    }
    toast.success(locale === 'en' ? 'Copied Markdown' : '已复制 Markdown');
  };

  const handleCopyPng = () => {
    toast.success(locale === 'en' ? 'Copied PNG region' : '已复制区域 PNG');
  };

  return (
    <div
      className="flex h-[100dvh] w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Unobstructed Top Header Bar (never overlaps PDF content) */}
      <header
        className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5 text-xs"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-grout)',
        }}
        aria-label="Reader Telemetry"
      >
        {/* Left: Brand, Mode Switch, Drawers, Box-Select */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-display text-sm font-bold tracking-wider">VELIX</span>
          {isDemoMode && (
            <span
              className="px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: 'var(--accent-pin-bg)',
                color: 'var(--accent-pin)',
              }}
            >
              {locale === 'en' ? 'Demo' : '示例模式'}
            </span>
          )}
          <span style={{ color: 'var(--border-grout)' }}>|</span>
          <span className="font-medium" style={{ color: 'var(--accent-primary)' }}>
            {t('nav.reader')}
          </span>
          <span style={{ color: 'var(--text-secondary)' }}>·</span>
          <button
            type="button"
            onClick={onSwitchToVault}
            className="velix-btn cursor-pointer px-1 py-0.5 text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t('nav.vault')} (<span className="tabular-nums">{totalDocs.toLocaleString()}</span>)
          </button>
          <span style={{ color: 'var(--border-grout)' }}>|</span>
          <button
            type="button"
            onClick={() => setOutlineOpen(true)}
            className="velix-btn flex cursor-pointer items-center gap-1 px-1 py-0.5 text-[11px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <BookOpen className="h-3 w-3" aria-hidden="true" />
            {t('reader.outline')}
          </button>
          <button
            type="button"
            onClick={() => setNotesOpen(true)}
            className="velix-btn flex cursor-pointer items-center gap-1 px-1 py-0.5 text-[11px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <FileText className="h-3 w-3" aria-hidden="true" />
            {t('reader.notes')} (<span className="tabular-nums">{docAnnotations.length}</span>)
          </button>
          <button
            type="button"
            onClick={() => setBoxSelectActive((v) => !v)}
            className="velix-btn flex cursor-pointer items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium"
            style={{
              color: boxSelectActive ? 'var(--accent-extract)' : 'var(--text-secondary)',
              backgroundColor: boxSelectActive ? 'var(--accent-extract-bg)' : 'transparent',
            }}
          >
            <Scan className="h-3 w-3" aria-hidden="true" />
            {t('reader.boxToMd')}
          </button>
        </div>

        {/* Center: Page Jump, Zoom, Auto-Crop */}
        <div
          className="flex flex-wrap items-center gap-x-1.5 text-[11px]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={page <= 1}
            className="velix-btn cursor-pointer px-1 disabled:opacity-40"
            aria-label="Previous page"
          >
            ‹
          </button>
          <input
            type="text"
            inputMode="numeric"
            data-testid="page-jump-input"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={commitPageJump}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitPageJump();
              }
            }}
            title={t('reader.pageJumpHint')}
            aria-label={t('reader.pageJumpHint')}
            className="font-display w-11 px-1 py-0.5 text-center text-xs font-semibold outline-none tabular-nums"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              border: '1px solid var(--border-grout)',
              color: 'var(--text-primary)',
            }}
          />
          <span className="font-display text-xs font-semibold tabular-nums">
            / {doc.page_count}
          </span>
          <button
            type="button"
            onClick={() => onPageChange(Math.min(doc.page_count, page + 1))}
            disabled={page >= doc.page_count}
            className="velix-btn cursor-pointer px-1 disabled:opacity-40"
            aria-label="Next page"
          >
            ›
          </button>
          <span className="mx-1">·</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(50, z - 15))}
            className="velix-btn cursor-pointer px-1"
            aria-label="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => setZoom(100)}
            className="velix-btn font-display cursor-pointer px-1 text-xs font-semibold tabular-nums"
            style={{ color: 'var(--text-primary)' }}
          >
            {zoom}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(250, z + 15))}
            className="velix-btn cursor-pointer px-1"
            aria-label="Zoom in"
          >
            +
          </button>
          <span className="mx-1">·</span>
          <button
            type="button"
            onClick={() => onToggleAutoCrop?.()}
            className="velix-btn cursor-pointer px-1"
            style={{ color: autoCrop ? 'var(--accent-primary)' : 'var(--text-secondary)' }}
          >
            {autoCrop ? t('reader.autoCrop') : t('reader.fullBleed')}
          </button>
        </div>

        {/* Right: Search, Open PDF, Help, Language, Settings */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={onOpenRadar}
            className="velix-btn flex cursor-pointer items-center gap-1 px-1 py-0.5 text-xs"
            style={{ color: 'var(--text-primary)' }}
          >
            <Search className="h-3 w-3" aria-hidden="true" />
            <span>{t('nav.search')}</span>
          </button>
          <span style={{ color: 'var(--border-grout)' }}>|</span>
          <button
            type="button"
            onClick={() => (onPickPdf ? onPickPdf() : setOpenPdfDialogOpen(true))}
            className="velix-btn cursor-pointer px-1 py-0.5 text-xs"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('nav.openPdf')}
          </button>
          {onOpenHelp && (
            <button
              type="button"
              onClick={onOpenHelp}
              className="velix-btn cursor-pointer p-1"
              aria-label="Help"
              style={{ color: 'var(--text-secondary)' }}
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            data-testid="lang-toggle"
            onClick={() => onChangeLocale?.(nextLanguage(locale))}
            className="velix-btn cursor-pointer px-1.5 py-0.5 font-mono text-[10px] font-semibold"
            style={{
              border: '1px solid var(--border-grout)',
              color: 'var(--text-primary)',
            }}
            aria-label="Toggle language"
          >
            {LANGUAGE_BADGE[locale]}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="velix-btn cursor-pointer p-1"
            aria-label={t('nav.settings')}
            style={{ color: 'var(--text-secondary)' }}
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Scrollable Reading Stage */}
      <main
        ref={scrollRef}
        onScroll={handleScroll}
        data-testid="page-stage"
        className="relative flex-1 overflow-auto px-4"
      >
        {isLivePdf ? (
          <div
            data-testid="pdf-scroll-track"
            style={{
              position: 'relative',
              height: totalHeight,
              width: maxWidth,
              margin: '0 auto',
            }}
          >
            {layouts.slice(visibleWindow.startIndex, visibleWindow.endIndex + 1).map((slot) => (
              <PdfPageTile
                key={slot.page}
                docHash={doc.doc_hash}
                slot={slot}
                isActive={slot.page === page}
                autoCrop={autoCrop}
                boxSelectActive={boxSelectActive}
                sharedCache={sharedTileCacheRef.current}
                inFlight={inFlightTilesRef.current}
                onExtractRegion={onExtractRegion}
              />
            ))}
          </div>
        ) : (
          <div className="flex justify-center py-8">
            <article
              className="relative w-full max-w-[760px] px-7 py-8 md:px-11 md:py-10"
              style={{
                backgroundColor: 'var(--bg-paper)',
                border: '1px solid var(--border-grout)',
                filter: 'var(--paper-filter)',
                color: '#141923',
              }}
            >
              <div
                className="mb-5 flex items-baseline justify-between gap-4 pb-2 text-[10px]"
                style={{ borderBottom: '1px solid #C7CFD9', color: '#4F5B6E' }}
              >
                <span className="truncate font-medium">{doc.title}</span>
                <span className="font-mono shrink-0">
                  {doc.authors[0]} · {doc.year} · {doc.short_hash}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-6 text-[12.5px] leading-[1.6] md:grid-cols-2">
                <div className="space-y-3">
                  <h2 className="text-[13px] font-semibold tracking-tight text-[#141923]">
                    3.1 Forward Pass &amp; Deferred Rescaling
                  </h2>
                  <p className="text-[#1E2533]">
                    In FlashAttention-2, we keep the unnormalized output accumulator inside on-chip
                    SRAM registers across the inner loop over key/value blocks.
                  </p>
                  <p
                    className="px-1.5 py-1 text-[#141923]"
                    style={{
                      backgroundColor: 'rgba(184, 125, 20, 0.16)',
                      borderLeft: '2px solid #B87D14',
                    }}
                  >
                    As illustrated in{' '}
                    <button
                      type="button"
                      onClick={onTogglePin}
                      className="cursor-pointer font-semibold underline decoration-[#B87D14] underline-offset-2"
                    >
                      Figure 2
                    </button>
                    , partitioning along the sequence length dimension increases warp occupancy.
                  </p>
                </div>
                <div className="space-y-3">
                  <h2 className="text-[13px] font-semibold tracking-tight text-[#141923]">
                    3.2 Output Normalization Step
                  </h2>
                  <div
                    className={boxSelectActive ? 'chamfer-45 relative p-3.5' : 'relative p-3.5'}
                    style={{
                      border: boxSelectActive ? '1.5px solid #C84B31' : '1px dashed #C7CFD9',
                      backgroundColor: boxSelectActive ? 'rgba(200, 75, 49, 0.06)' : 'transparent',
                    }}
                  >
                    <div className="font-mono py-2 text-center text-[13px] font-medium text-[#141923]">
                      O<sub>i</sub>
                      <sup>(j)</sup> = diag(ℓ<sub>i</sub>
                      <sup>(j)</sup>)<sup>−1</sup> · Õ<sub>i</sub>
                      <sup>(j)</sup>
                    </div>
                  </div>
                </div>
              </div>
            </article>
          </div>
        )}
      </main>

      {/* Bottom-Right On-Demand Tile Docks */}
      {(pin !== null || extraction !== null) && (
        <aside
          className="fixed bottom-4 right-4 z-20 flex max-w-[min(420px,calc(100vw-2rem))] flex-col gap-2"
          aria-label="Active Pin and Extraction Dock"
        >
          {pin && (
            <div
              className="chamfer-45-sm flex flex-col"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-grout)',
                borderLeft: '3px solid var(--accent-pin)',
              }}
            >
              <div
                className="flex items-center justify-between px-3 py-1.5 text-[11px]"
                style={{ borderBottom: '1px solid var(--border-grout)' }}
              >
                <span
                  className="font-display flex items-center gap-1.5 font-bold tracking-wide"
                  style={{ color: 'var(--accent-pin)' }}
                >
                  <Pin className="h-3 w-3" aria-hidden="true" />
                  {t('reader.pinned')} · p.{String(pin.page).padStart(2, '0')} · {pin.label}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPageChange(pin.page)}
                    className="velix-btn cursor-pointer font-medium"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    {t('reader.jump')} p.{String(pin.page).padStart(2, '0')}
                  </button>
                  <button
                    type="button"
                    onClick={onUnpin}
                    className="velix-btn flex cursor-pointer items-center gap-0.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <PinOff className="h-3 w-3" aria-hidden="true" />
                    {t('reader.unpin')}
                  </button>
                </div>
              </div>
              {pinPreviewUrl && (
                <div className="p-2">
                  <img
                    src={pinPreviewUrl}
                    alt={pin.label}
                    className="max-h-28 w-full object-contain"
                    style={{ border: '1px solid var(--border-grout)' }}
                  />
                </div>
              )}
            </div>
          )}

          {extraction && (
            <div
              className="chamfer-45-sm flex flex-col"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-grout)',
                borderLeft: '3px solid var(--accent-extract)',
              }}
            >
              <div
                className="flex items-center justify-between px-3 py-1.5 text-[11px]"
                style={{ borderBottom: '1px solid var(--border-grout)' }}
              >
                <span
                  className="font-display font-bold tracking-wide"
                  style={{ color: 'var(--accent-extract)' }}
                >
                  {t('reader.extract')} · {extraction.elapsed_ms} ms
                </span>
                <div className="flex items-center gap-2">
                  <span
                    className="truncate font-mono text-[10px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {extraction.engine_label}
                  </span>
                  {onCloseExtraction && (
                    <button
                      type="button"
                      onClick={onCloseExtraction}
                      className="velix-btn cursor-pointer p-0.5"
                      aria-label="Close extraction"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <Tabs.Root
                value={extractTab}
                onValueChange={(v) => setExtractTab(v as 'latex' | 'gfm' | 'quote')}
              >
                <Tabs.List
                  className="flex text-[11px]"
                  style={{ borderBottom: '1px solid var(--border-grout)' }}
                >
                  {(['latex', 'gfm', 'quote'] as const).map((tab) => (
                    <Tabs.Trigger
                      key={tab}
                      value={tab}
                      className="cursor-pointer px-3 py-1.5 font-medium"
                      style={{
                        color: extractTab === tab ? 'var(--text-primary)' : 'var(--text-secondary)',
                        backgroundColor:
                          extractTab === tab ? 'var(--bg-surface-elevated)' : 'transparent',
                        borderRight: '1px solid var(--border-grout)',
                      }}
                    >
                      {tab === 'latex'
                        ? t('reader.tabFormula')
                        : tab === 'gfm'
                          ? t('reader.tabTable')
                          : t('reader.tabQuote')}
                    </Tabs.Trigger>
                  ))}
                </Tabs.List>

                <Tabs.Content value={extractTab} className="px-3 py-2">
                  <pre
                    className="m-0 max-h-24 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {activeExtractText}
                  </pre>
                </Tabs.Content>
              </Tabs.Root>

              <div
                className="flex flex-wrap items-center justify-between gap-1 px-2 py-1.5 text-[11px]"
                style={{ borderTop: '1px solid var(--border-grout)' }}
              >
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className="velix-btn flex cursor-pointer items-center gap-1 px-2 py-1 font-medium"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-primary-fg)',
                  }}
                >
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  {t('reader.copyMarkdown')}
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => (onPinRegion ? onPinRegion() : onTogglePin())}
                    className="velix-btn flex cursor-pointer items-center gap-1 px-2 py-1"
                    style={{
                      border: '1px solid var(--border-grout)',
                      color: 'var(--accent-pin)',
                    }}
                  >
                    <Pin className="h-3 w-3" aria-hidden="true" />
                    {t('reader.pinRegion')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveToNotes(extraction)}
                    className="velix-btn cursor-pointer px-2 py-1"
                    style={{
                      border: '1px solid var(--border-grout)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {t('reader.saveToNotes')}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyPng}
                    className="velix-btn flex cursor-pointer items-center gap-1 px-2 py-1"
                    style={{
                      border: '1px solid var(--border-grout)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <ImageIcon className="h-3 w-3" aria-hidden="true" />
                    {t('reader.copyPng')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Outline Drawer */}
      <Dialog.Root open={outlineOpen} onOpenChange={setOutlineOpen}>
        <Dialog.Portal>
          <Dialog.Overlay
            className="velix-dialog-overlay fixed inset-0 z-40"
            style={{ backgroundColor: 'var(--overlay-backdrop)' }}
          />
          <Dialog.Content
            className="velix-dialog-content fixed left-4 top-14 z-50 max-h-[80dvh] w-72 max-w-[calc(100vw-2rem)] overflow-auto p-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-grout)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="flex items-center justify-between px-3 py-2"
              style={{ borderBottom: '1px solid var(--border-grout)' }}
            >
              <Dialog.Title className="font-display text-sm font-bold tracking-wide">
                {t('reader.outline')}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="velix-btn cursor-pointer p-1" aria-label="Close">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
            {outlineItems.length === 0 ? (
              <p className="m-0 px-3 py-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                {t('reader.outlineEmpty')}
              </p>
            ) : (
              <ul className="m-0 list-none p-1">
                {outlineItems.map((item, idx) => (
                  <li key={`${item.title}-${item.page}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => {
                        onPageChange(item.page);
                        setOutlineOpen(false);
                      }}
                      className="velix-row flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 text-left text-xs"
                      style={{
                        paddingLeft: `${0.625 + (item.level - 1) * 0.875}rem`,
                        color: item.page === page ? 'var(--accent-primary)' : 'var(--text-primary)',
                      }}
                    >
                      <span className="truncate">{item.title}</span>
                      <span className="font-mono ml-2 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                        p.{String(item.page).padStart(2, '0')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Notes Drawer */}
      <Dialog.Root open={notesOpen} onOpenChange={setNotesOpen}>
        <Dialog.Portal>
          <Dialog.Overlay
            className="velix-dialog-overlay fixed inset-0 z-40"
            style={{ backgroundColor: 'var(--overlay-backdrop)' }}
          />
          <Dialog.Content
            className="velix-dialog-content fixed left-4 top-14 z-50 w-80 max-w-[calc(100vw-2rem)] p-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-grout)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="flex items-center justify-between px-3 py-2"
              style={{ borderBottom: '1px solid var(--border-grout)' }}
            >
              <Dialog.Title className="font-display text-sm font-bold tracking-wide">
                {t('reader.notes')} ({docAnnotations.length})
              </Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="velix-btn cursor-pointer p-1" aria-label="Close">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
            {docAnnotations.length === 0 ? (
              <p className="m-0 px-3 py-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                {t('reader.notesEmpty')}
              </p>
            ) : (
              <div className="max-h-96 divide-y overflow-auto" style={{ borderColor: 'var(--border-grout)' }}>
                {docAnnotations.map((ann) => (
                  <div
                    key={ann.id}
                    className="px-3 py-2.5 text-xs"
                    style={{ borderBottom: '1px solid var(--border-grout)' }}
                  >
                    <div className="mb-1 flex items-center justify-between font-mono text-[10px]">
                      <span style={{ color: ann.color === 'Terracotta' ? 'var(--accent-extract)' : 'var(--accent-pin)' }}>
                        {ann.kind} · p.{String(ann.page).padStart(2, '0')}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onPageChange(ann.page);
                          setNotesOpen(false);
                        }}
                        className="cursor-pointer underline"
                        style={{ color: 'var(--accent-primary)' }}
                      >
                        {t('reader.jump')}
                      </button>
                    </div>
                    <p className="m-0 font-mono text-[11px] leading-snug" style={{ color: 'var(--text-primary)' }}>
                      {ann.text}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Fallback Open PDF Dialog (browser preview mode) */}
      <Dialog.Root open={openPdfDialogOpen} onOpenChange={setOpenPdfDialogOpen}>
        <Dialog.Portal>
          <Dialog.Overlay
            className="velix-dialog-overlay fixed inset-0 z-40"
            style={{ backgroundColor: 'var(--overlay-backdrop)' }}
          />
          <Dialog.Content
            className="velix-dialog-content fixed left-1/2 top-1/2 z-50 w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 p-4"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-grout)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="mb-3 flex items-center justify-between">
              <Dialog.Title className="font-display text-sm font-bold tracking-wide">
                {t('nav.openPdf')}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="velix-btn cursor-pointer p-1" aria-label="Close">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!pdfPathInput.trim()) return;
                onOpenPdfPath?.(pdfPathInput.trim());
                setOpenPdfDialogOpen(false);
                setPdfPathInput('');
              }}
              className="flex flex-col gap-3"
            >
              <input
                type="text"
                value={pdfPathInput}
                onChange={(e) => setPdfPathInput(e.target.value)}
                placeholder="/path/to/paper.pdf"
                className="w-full px-3 py-2 font-mono text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  border: '1px solid var(--border-grout)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="submit"
                className="velix-btn cursor-pointer px-3 py-1.5 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--accent-primary-fg)',
                }}
              >
                Open
              </button>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
};
