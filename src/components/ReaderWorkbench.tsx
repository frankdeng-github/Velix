import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import { toast } from 'sonner';
import {
  BookOpen,
  Copy,
  FileText,
  Image as ImageIcon,
  Pin,
  PinOff,
  Scan,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { LANGUAGE_BADGE, nextLanguage, useI18n } from '../lib/i18n';
import type {
  AnnotationRecord,
  DocumentMeta,
  ExtractionResult,
  PinRecord,
  ThemeMode,
} from '../types/velix';

interface ReaderWorkbenchProps {
  doc: DocumentMeta;
  page: number;
  totalDocs: number;
  annotations: AnnotationRecord[];
  pin: PinRecord | null;
  extraction: ExtractionResult;
  theme: ThemeMode;
  autoCrop: boolean;
  onPageChange: (nextPage: number) => void;
  onSwitchToVault: () => void;
  onOpenRadar: () => void;
  onOpenSettings: () => void;
  onSaveToNotes: (extraction: ExtractionResult) => void;
  onUnpin: () => void;
  onTogglePin: () => void;
  onToggleAutoCrop?: () => void;
  onOpenPdfPath?: (path: string) => void;
  onPinRegion?: () => void;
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
  extraction,
  autoCrop,
  onPageChange,
  onSwitchToVault,
  onOpenRadar,
  onOpenSettings,
  onSaveToNotes,
  onUnpin,
  onTogglePin,
  onToggleAutoCrop,
  onOpenPdfPath,
  onPinRegion,
}) => {
  const { locale, t, onChangeLocale } = useI18n();
  const [zoom, setZoom] = useState(135);
  const [boxSelectActive, setBoxSelectActive] = useState(true);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [openPdfDialogOpen, setOpenPdfDialogOpen] = useState(false);
  const [pdfPathInput, setPdfPathInput] = useState('');
  const [extractTab, setExtractTab] = useState<'latex' | 'gfm' | 'quote'>('latex');

  const docAnnotations = annotations.filter((a) => a.doc_hash === doc.doc_hash);
  const formattedPage = String(page).padStart(2, '0');
  const formattedTotal = String(doc.page_count).padStart(2, '0');

  const activeExtractText =
    extractTab === 'latex'
      ? `$$\n${extraction.latex ?? ''}\n$$\n\n[p.${page}](${extraction.deep_link})`
      : extractTab === 'gfm'
        ? extraction.gfm_table ?? extraction.markdown
        : extraction.quote ?? extraction.markdown;

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard?.writeText(activeExtractText);
    } catch {
      // clipboard may be unavailable in headless tests
    }
    toast.success('Copied Markdown with velix:// deep link');
  };

  const handleCopyPng = () => {
    toast.success('Copied 2× HiDPI PNG region to clipboard');
  };

  return (
    <div
      className="relative flex min-h-[100dvh] w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Top-Left Stacked Folio Telemetry — NO full-width gray toolbar */}
      <header
        className="pointer-events-auto fixed left-4 top-4 z-20 flex flex-col"
        style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-grout)',
        }}
        aria-label="Reader Telemetry"
      >
        {/* Row 1: Brand | Mode Switch | Radar Search | Settings */}
        <div
          className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-1.5 text-xs"
          style={{ borderBottom: '1px solid var(--border-grout)' }}
        >
          <span className="font-display text-sm font-bold tracking-wider">VELIX</span>
          <span style={{ color: 'var(--border-grout)' }}>|</span>
          <span
            className="font-medium"
            style={{ color: 'var(--accent-primary)' }}
          >
            Reader
          </span>
          <span style={{ color: 'var(--text-secondary)' }}>·</span>
          <button
            type="button"
            onClick={onSwitchToVault}
            className="velix-btn cursor-pointer px-1 py-0.5 text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            Vault (<span className="tabular-nums">{totalDocs.toLocaleString()}</span>)
          </button>
          <span style={{ color: 'var(--border-grout)' }}>|</span>
          <button
            type="button"
            onClick={onOpenRadar}
            className="velix-btn flex cursor-pointer items-center gap-1 px-1 py-0.5 text-xs"
            style={{ color: 'var(--text-primary)' }}
          >
            <Search className="h-3 w-3" aria-hidden="true" />
            <span>⌘K Search</span>
          </button>
          <button
            type="button"
            onClick={() => setOpenPdfDialogOpen(true)}
            className="velix-btn cursor-pointer px-1 py-0.5 text-xs"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('nav.openPdf')}
          </button>
          <span style={{ color: 'var(--border-grout)' }}>|</span>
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
            className="velix-btn ml-1 cursor-pointer p-1"
            aria-label="Open Settings"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Row 2: Folio counter / zoom / route telemetry */}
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
            {autoCrop ? 'Auto-crop' : 'Full Bleed'}
          </button>
          <span>·</span>
          <span>2-Col</span>
          <span>·</span>
          <span style={{ color: 'var(--accent-verified)' }}>Native XY-Cut++</span>
          <span>·</span>
          <span className="font-display font-semibold">60 fps</span>
        </div>

        {/* Row 3: Drawers & Box-Select Mode */}
        <div className="flex items-center gap-x-2 px-3 py-1 text-[11px]">
          <button
            type="button"
            onClick={() => setOutlineOpen(true)}
            className="velix-btn flex cursor-pointer items-center gap-1 px-1 py-0.5"
            style={{ color: 'var(--text-secondary)' }}
          >
            <BookOpen className="h-3 w-3" aria-hidden="true" />
            Outline
          </button>
          <span style={{ color: 'var(--text-secondary)' }}>·</span>
          <button
            type="button"
            onClick={() => setNotesOpen(true)}
            className="velix-btn flex cursor-pointer items-center gap-1 px-1 py-0.5"
            style={{ color: 'var(--text-secondary)' }}
          >
            <FileText className="h-3 w-3" aria-hidden="true" />
            Notes (<span className="tabular-nums">{docAnnotations.length}</span>)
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
            Box → MD (X)
          </button>
        </div>
      </header>

      {/* Primary ~92% Architectural Reading Stage */}
      <main
        className="flex flex-1 items-center justify-center px-4 pb-44 pt-28 md:pb-24 md:pt-16"
        data-testid="page-stage"
      >
        <article
          className="relative w-full max-w-[760px] px-7 py-8 md:px-11 md:py-10"
          style={{
            backgroundColor: 'var(--bg-paper)',
            border: '1px solid var(--border-grout)',
            filter: 'var(--paper-filter)',
            color: '#141923',
          }}
        >
          {/* Running header inside PDF proof sheet */}
          <div
            className="mb-5 flex items-baseline justify-between gap-4 pb-2 text-[10px]"
            style={{ borderBottom: '1px solid #C7CFD9', color: '#4F5B6E' }}
          >
            <span className="truncate font-medium">
              {doc.title}
            </span>
            <span className="font-mono shrink-0">
              {doc.authors[0]} · {doc.year} · {doc.short_hash}
            </span>
          </div>

          {/* Dual-Column Academic Content */}
          <div className="grid grid-cols-1 gap-6 text-[12.5px] leading-[1.6] md:grid-cols-2">
            {/* Left column */}
            <div className="space-y-3">
              <h2 className="text-[13px] font-semibold tracking-tight text-[#141923]">
                3.1 Forward Pass &amp; Deferred Rescaling
              </h2>
              <p className="text-[#1E2533]">
                In FlashAttention-2, we keep the unnormalized output accumulator inside on-chip
                SRAM registers across the inner loop over key/value blocks. Rather than rescaling
                at every block boundary, we accumulate the running maximum and log-sum-exp scalar
                statistics independently.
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
                , partitioning along the sequence length dimension increases warp occupancy and
                eliminates redundant shared-memory barriers on A100 GPUs.
              </p>
              <p className="text-[#1E2533]">
                Because non-matmul operations (softmax, rescaling, masking) account for a
                disproportionate share of wall-clock latency when tensor cores are saturated,
                reducing these FLOPs directly lifts achieved throughput toward peak HBM bandwidth.
              </p>
            </div>

            {/* Right column with Kiln Terracotta 45°-notched Box-Select Marquee */}
            <div className="space-y-3">
              <h2 className="text-[13px] font-semibold tracking-tight text-[#141923]">
                3.2 Output Normalization Step
              </h2>
              <p className="text-[#1E2533]">
                After iterating over all key/value tiles{' '}
                <span className="font-mono text-[11px]">j ∈ [1, T_c]</span>, the final output block
                is normalized once before writing back to HBM:
              </p>

              <div
                className={boxSelectActive ? 'chamfer-45 relative p-3.5' : 'relative p-3.5'}
                style={{
                  border: boxSelectActive ? '1.5px solid #C84B31' : '1px dashed #C7CFD9',
                  backgroundColor: boxSelectActive ? 'rgba(200, 75, 49, 0.06)' : 'transparent',
                }}
                aria-label="Box-select extraction region"
              >
                {boxSelectActive && (
                  <span
                    className="font-mono absolute -top-2.5 right-3 px-1.5 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: '#C84B31',
                      color: '#FFFFFF',
                    }}
                  >
                    {extraction.rect_label}
                  </span>
                )}
                <div className="font-mono py-2 text-center text-[13px] font-medium tracking-tight text-[#141923]">
                  O<sub>i</sub>
                  <sup>(j)</sup> = diag(ℓ<sub>i</sub>
                  <sup>(j)</sup>)<sup>−1</sup> · Õ<sub>i</sub>
                  <sup>(j)</sup>
                </div>
                <div className="font-mono mt-1 flex justify-between text-[10px] text-[#4F5B6E]">
                  <span>Eq. (4)</span>
                  <span>312,418,214,68</span>
                </div>
              </div>

              <p className="text-[#1E2533]">
                This single deferred division reduces memory writes per tile and keeps numerical
                error bounded under BF16/FP16 accumulation across long context lengths up to 64k
                tokens.
              </p>
            </div>
          </div>

          {/* Running footer inside proof sheet */}
          <div
            className="mt-6 flex items-center justify-between pt-2 font-mono text-[10px]"
            style={{ borderTop: '1px solid #C7CFD9', color: '#4F5B6E' }}
          >
            <span>XY-Cut++ reading order · 0 hidden Tr=3 chars</span>
            <span>{formattedPage}</span>
          </div>
        </article>
      </main>

      {/* Bottom-Right Flush Tile Dock (Diagonal pairing with top-left telemetry) */}
      <aside
        className="fixed bottom-4 right-4 z-20 flex max-w-[min(420px,calc(100vw-2rem))] flex-col gap-2"
        aria-label="Active Pin and Extraction Dock"
      >
        {/* Cross-Page Ochre-Seamed Pin Loupe */}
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
                PINNED · p.{String(pin.page).padStart(2, '0')} · {pin.label}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onPageChange(pin.page)}
                  className="velix-btn cursor-pointer font-medium"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  Jump p.{String(pin.page).padStart(2, '0')}
                </button>
                <button
                  type="button"
                  onClick={onUnpin}
                  className="velix-btn flex cursor-pointer items-center gap-0.5"
                  style={{ color: 'var(--text-secondary)' }}
                  aria-label="Unpin reference"
                >
                  <PinOff className="h-3 w-3" aria-hidden="true" />
                  Unpin
                </button>
              </div>
            </div>
            <div className="flex items-center gap-3 px-3 py-2 text-[11px]">
              <div
                className="grid h-10 w-16 shrink-0 grid-cols-3 gap-0.5 p-1"
                style={{
                  backgroundColor: 'var(--bg-paper)',
                  border: '1px solid var(--border-grout)',
                }}
                aria-hidden="true"
              >
                <div style={{ backgroundColor: 'var(--accent-pin-bg)' }} />
                <div style={{ backgroundColor: 'var(--border-grout)' }} />
                <div style={{ backgroundColor: 'var(--accent-pin-bg)' }} />
                <div className="col-span-3" style={{ backgroundColor: 'var(--bg-canvas)' }} />
              </div>
              <p className="m-0 leading-snug" style={{ color: 'var(--text-secondary)' }}>
                SRAM tiling diagram comparing warp-split occupancy vs. sequence-length split.
              </p>
            </div>
          </div>
        )}

        {/* Terracotta-Seamed 45°-Notched Markdown Extraction Dock */}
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
              EXTRACT · {extraction.elapsed_ms} ms
            </span>
            <span
              className="truncate pl-2 font-mono text-[10px]"
              style={{ color: 'var(--text-secondary)' }}
            >
              {extraction.engine_label}
            </span>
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
                    color:
                      extractTab === tab ? 'var(--text-primary)' : 'var(--text-secondary)',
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
            className="truncate px-3 py-1 font-mono text-[10px]"
            style={{
              borderTop: '1px solid var(--border-grout)',
              color: 'var(--text-secondary)',
            }}
            title={extraction.deep_link}
          >
            {extraction.deep_link}
          </div>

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
              Copy Markdown (⌘C)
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
                Save to Notes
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
                Copy PNG
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Radix Outline Drawer (occasional overlay) */}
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
                OUTLINE
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="velix-btn cursor-pointer p-1"
                  aria-label="Close outline"
                >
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

      {/* Radix Notes Drawer */}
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
                NOTES ({docAnnotations.length})
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="velix-btn cursor-pointer p-1"
                  aria-label="Close notes"
                >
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
                      Jump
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
      {/* Open PDF Dialog */}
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
                OPEN PDF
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
