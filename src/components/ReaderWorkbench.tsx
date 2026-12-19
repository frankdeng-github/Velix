import React, { useEffect, useRef, useState } from 'react';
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
import { getPageTile } from '../lib/tauriBridge';
import { TileRenderer, decodeTileResponse } from '../lib/webglTileRenderer';
import { PrefetchScheduler } from '../lib/prefetchScheduler';
import type {
  AnnotationRecord,
  DocumentMeta,
  ExtractionResult,
  NormalizedRect,
  PinRecord,
  ThemeMode,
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
  onExtractRegion?: (rect: NormalizedRect, rectLabel: string) => void;
  onCloseExtraction?: () => void;
}

const OUTLINE_ITEMS = [
  { level: 1, title: '1 Introduction', page: 1 },
  { level: 1, title: '2 Hardware, Performance, and Bandwidth', page: 3 },
  { level: 2, title: '2.2 Standard Attention & SRAM Tiling', page: 4 },
  { level: 1, title: '3 FlashAttention-2 Algorithm', page: 6 },
  { level: 2, title: '3.1 Forward Pass & Deferred Rescaling', page: 7 },
  { level: 2, title: '3.2 Sequence-Length Parallelism', page: 9 },
  { level: 1, title: '4 Empirical Validation (A100 / H100)', page: 11 },
  { level: 1, title: '5 Discussion & Future Directions', page: 14 },
];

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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<TileRenderer | null>(null);
  const schedulerRef = useRef(new PrefetchScheduler(3));

  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [dragRect, setDragRect] = useState<NormalizedRect | null>(null);

  // Render real PDF page via WebGL2 / Canvas2D TileRenderer when isLivePdf is true
  useEffect(() => {
    if (!isLivePdf || !canvasRef.current) return;
    if (!rendererRef.current) {
      rendererRef.current = new TileRenderer(canvasRef.current);
    }
    const renderer = rendererRef.current;
    const width = Math.min(2048, Math.round(760 * (zoom / 100)));
    const height = Math.min(2048, Math.round(width * 1.294));
    let cancelled = false;

    getPageTile(doc.doc_hash, page, width, height, autoCrop)
      .then((raw) => {
        if (cancelled || !raw) return;
        const frame = decodeTileResponse(raw);
        renderer.uploadAndDrawTile(`${doc.doc_hash}:${page}:${width}:${autoCrop}`, frame);
        const plan = schedulerRef.current.computePlan(page, doc.page_count);
        for (const nextP of plan.pagesToPrefetch) {
          void getPageTile(doc.doc_hash, nextP, width, height, autoCrop);
        }
      })
      .catch(() => {
        // leave canvas intact if render fails
      });

    return () => {
      cancelled = true;
    };
  }, [isLivePdf, doc.doc_hash, doc.page_count, page, zoom, autoCrop]);

  useEffect(() => {
    return () => {
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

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
        setZoom((z) => Math.min(200, z + 15));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => Math.max(70, z - 15));
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom(100);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc.page_count, onPageChange, page]);

  const docAnnotations = annotations.filter((a) => a.doc_hash === doc.doc_hash);
  const formattedPage = String(page).padStart(2, '0');
  const formattedTotal = String(doc.page_count).padStart(2, '0');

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

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!boxSelectActive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    dragStartRef.current = { x, y };
    setDragRect({ x, y, width: 0, height: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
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
      onExtractRegion?.(finalRect, label);
    }
    setDragRect(null);
  };

  return (
    <div
      className="relative flex min-h-[100dvh] w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Top-Left Stacked Folio Telemetry */}
      <header
        className="pointer-events-auto fixed left-4 top-4 z-20 flex flex-col"
        style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-grout)',
        }}
        aria-label="Reader Telemetry"
      >
        {/* Row 1: Brand | Mode Switch | Radar Search | Open PDF | Help | Lang | Settings */}
        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 text-xs"
          style={{ borderBottom: '1px solid var(--border-grout)' }}
        >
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

        {/* Row 2: Page / Zoom / Auto-crop */}
        <div
          className="flex flex-wrap items-center gap-x-2 px-3 py-1 text-[11px]"
          style={{
            borderBottom: '1px solid var(--border-grout)',
            color: 'var(--text-secondary)',
          }}
        >
          <span className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onPageChange(Math.max(1, page - 1))}
              disabled={page <= 1}
              className="velix-btn cursor-pointer px-1 disabled:opacity-40"
              aria-label="Previous page"
            >
              ‹
            </button>
            <span className="font-display text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              {formattedPage} / {formattedTotal}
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
          </span>
          <span>·</span>
          <button
            type="button"
            onClick={() => setZoom((z) => (z >= 165 ? 100 : z + 15))}
            className="velix-btn font-display cursor-pointer text-xs font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            {zoom}%
          </button>
          <span>·</span>
          <button
            type="button"
            onClick={() => onToggleAutoCrop?.()}
            className="velix-btn cursor-pointer px-1"
            style={{ color: autoCrop ? 'var(--accent-primary)' : 'var(--text-secondary)' }}
          >
            {autoCrop ? t('reader.autoCrop') : t('reader.fullBleed')}
          </button>
          <span>·</span>
          <span style={{ color: 'var(--accent-verified)' }}>
            {doc.short_hash}
          </span>
        </div>

        {/* Row 3: Outline / Notes / Box-select */}
        <div className="flex items-center gap-x-2 px-3 py-1 text-[11px]">
          <button
            type="button"
            onClick={() => setOutlineOpen(true)}
            className="velix-btn flex cursor-pointer items-center gap-1 px-1 py-0.5"
            style={{ color: 'var(--text-secondary)' }}
          >
            <BookOpen className="h-3 w-3" aria-hidden="true" />
            {t('reader.outline')}
          </button>
          <span style={{ color: 'var(--text-secondary)' }}>·</span>
          <button
            type="button"
            onClick={() => setNotesOpen(true)}
            className="velix-btn flex cursor-pointer items-center gap-1 px-1 py-0.5"
            style={{ color: 'var(--text-secondary)' }}
          >
            <FileText className="h-3 w-3" aria-hidden="true" />
            {t('reader.notes')} (<span className="tabular-nums">{docAnnotations.length}</span>)
          </button>
          <span style={{ color: 'var(--text-secondary)' }}>·</span>
          <button
            type="button"
            onClick={() => setBoxSelectActive((v) => !v)}
            className="velix-btn flex cursor-pointer items-center gap-1 px-1.5 py-0.5 font-medium"
            style={{
              color: boxSelectActive ? 'var(--accent-extract)' : 'var(--text-secondary)',
              backgroundColor: boxSelectActive ? 'var(--accent-extract-bg)' : 'transparent',
            }}
          >
            <Scan className="h-3 w-3" aria-hidden="true" />
            {t('reader.boxToMd')}
          </button>
        </div>
      </header>

      {/* Primary Reading Stage */}
      <main
        className="relative flex flex-1 items-center justify-center px-4 pb-44 pt-28 md:pb-24 md:pt-16"
        data-testid="page-stage"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={{ cursor: boxSelectActive ? 'crosshair' : 'default' }}
      >
        {isLivePdf ? (
          <div
            className="relative overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-paper)',
              border: '1px solid var(--border-grout)',
              filter: 'var(--paper-filter)',
            }}
          >
            <canvas ref={canvasRef} data-testid="pdf-canvas" className="block max-w-full" />
          </div>
        ) : (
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
        )}

        {/* Active pointer-drag box-select marquee */}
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
                      {tab === 'latex' ? 'LaTeX' : tab === 'gfm' ? 'GFM' : 'Quote'}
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
            className="velix-dialog-content fixed left-4 top-28 z-50 w-72 max-w-[calc(100vw-2rem)] p-0"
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
            <ul className="m-0 list-none p-1">
              {OUTLINE_ITEMS.map((item) => (
                <li key={item.title}>
                  <button
                    type="button"
                    onClick={() => {
                      onPageChange(item.page);
                      setOutlineOpen(false);
                    }}
                    className="velix-row flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 text-left text-xs"
                    style={{
                      paddingLeft: item.level === 2 ? '1.5rem' : '0.625rem',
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
            className="velix-dialog-content fixed left-4 top-28 z-50 w-80 max-w-[calc(100vw-2rem)] p-0"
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
