import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { toast } from 'sonner';
import { FolderPlus, Search, Settings, X } from 'lucide-react';
import { LANGUAGE_BADGE, formatRouteSummary, nextLanguage, useI18n } from '../lib/i18n';
import type { AnnotationRecord, DocumentMeta, WatchedFolder } from '../types/velix';
import { buildObsidianPreview } from '../lib/tauriBridge';

interface VaultViewProps {
  docs: DocumentMeta[];
  watchedFolders: WatchedFolder[];
  annotations: AnnotationRecord[];
  selectedDocHash: string;
  onSelectDoc: (doc: DocumentMeta) => void;
  onOpenReader: (doc: DocumentMeta) => void;
  onOpenRadar: () => void;
  onOpenSettings: () => void;
  onAddWatchedFolder: (path?: string, readOnly?: boolean) => void;
  onOpenPdfPath?: (path: string) => void;
}

export const VaultView: React.FC<VaultViewProps> = ({
  docs,
  watchedFolders,
  annotations,
  selectedDocHash,
  onSelectDoc,
  onOpenReader,
  onOpenRadar,
  onOpenSettings,
  onAddWatchedFolder,
  onOpenPdfPath,
}) => {
  const { locale, t, onChangeLocale } = useI18n();
  const [filterPath, setFilterPath] = useState<string | null>(null);
  const [watchOpen, setWatchOpen] = useState(false);
  const [folderPath, setFolderPath] = useState('');
  const [folderReadOnly, setFolderReadOnly] = useState(false);
  const [openPdfOpen, setOpenPdfOpen] = useState(false);
  const [pdfPath, setPdfPath] = useState('');

  const visibleDocs = filterPath
    ? docs.filter((d) => d.file_path.startsWith(filterPath))
    : docs;

  const selectedDoc =
    visibleDocs.find((d) => d.doc_hash === selectedDocHash) ?? visibleDocs[0] ?? null;

  const obsidianMarkdown = selectedDoc
    ? buildObsidianPreview(selectedDoc, annotations)
    : '';

  const totalPdfCount =
    docs.length === 0
      ? 0
      : watchedFolders.reduce((sum, f) => sum + f.doc_count, 0) || docs.length;

  return (
    <div
      className="flex min-h-[100dvh] w-full flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Top 1px-grout bar */}
      <header
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-grout)',
        }}
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="font-display text-sm font-bold tracking-wider">VELIX</span>
          <span style={{ color: 'var(--border-grout)' }}>|</span>
          <button
            type="button"
            onClick={() => selectedDoc && onOpenReader(selectedDoc)}
            className="velix-btn cursor-pointer px-1 py-0.5"
            style={{ color: 'var(--text-secondary)' }}
          >
            Reader
          </button>
          <span style={{ color: 'var(--text-secondary)' }}>·</span>
          <span className="font-medium" style={{ color: 'var(--accent-primary)' }}>
            Vault (<span className="tabular-nums">{totalPdfCount.toLocaleString()}</span>)
          </span>
          <span style={{ color: 'var(--border-grout)' }}>|</span>
          <span
            className="font-display text-xs font-semibold tabular-nums"
            style={{ color: 'var(--text-secondary)' }}
          >
            VAULT / {totalPdfCount.toLocaleString()} PDFs · {watchedFolders.length} watched folders · Tantivy ready
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenRadar}
            className="velix-btn flex cursor-pointer items-center gap-1 px-2 py-1 text-xs"
            style={{
              border: '1px solid var(--border-grout)',
              color: 'var(--text-primary)',
            }}
          >
            <Search className="h-3 w-3" aria-hidden="true" />
            ⌘K Search
          </button>
          <button
            type="button"
            data-testid="lang-toggle"
            onClick={() => onChangeLocale?.(nextLanguage(locale))}
            className="velix-btn cursor-pointer px-1.5 py-1 font-mono text-[10px] font-semibold"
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
            className="velix-btn cursor-pointer p-1.5"
            aria-label="Open Settings"
            style={{
              border: '1px solid var(--border-grout)',
              color: 'var(--text-secondary)',
            }}
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Watched folders strip (read-only Zotero indicator) */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-[11px]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-grout)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFilterPath(null)}
            className="cursor-pointer font-mono px-2 py-0.5"
            style={{
              backgroundColor: filterPath === null ? 'var(--accent-primary)' : 'transparent',
              color: filterPath === null ? 'var(--accent-primary-fg)' : 'var(--text-secondary)',
              border: '1px solid var(--border-grout)',
            }}
          >
            {t('vault.allFolders')}
          </button>
          {watchedFolders.map((folder) => {
            const active = filterPath === folder.path;
            return (
              <button
                key={folder.path}
                type="button"
                onClick={() => setFilterPath(active ? null : folder.path)}
                className="cursor-pointer font-mono px-2 py-0.5"
                style={{
                  backgroundColor: active ? 'var(--accent-primary)' : 'transparent',
                  color: active ? 'var(--accent-primary-fg)' : 'var(--text-secondary)',
                  border: '1px solid var(--border-grout)',
                }}
              >
                {folder.path} ({folder.doc_count}
                {folder.read_only ? ' · read-only' : ''})
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOpenPdfOpen(true)}
            className="velix-btn cursor-pointer px-2 py-1 text-[11px] font-medium"
            style={{
              border: '1px solid var(--border-grout)',
              color: 'var(--text-primary)',
            }}
          >
            Open PDF
          </button>
          <button
            type="button"
            onClick={() => setWatchOpen(true)}
            className="velix-btn flex cursor-pointer items-center gap-1 px-2 py-1 text-[11px] font-medium"
            style={{
              border: '1px solid var(--border-grout)',
              color: 'var(--text-primary)',
            }}
          >
            <FolderPlus className="h-3 w-3" aria-hidden="true" />
            {t('vault.watchFolder')}
          </button>
        </div>
      </div>

      {/* Main 68% Specimen Ledger / 32% Inspector Split */}
      {visibleDocs.length === 0 ? (
        <main className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
          <h2 className="font-display mb-2 text-lg font-bold tracking-wide">
            No PDFs indexed yet
          </h2>
          <p
            className="mb-5 max-w-md text-xs leading-relaxed"
            style={{ color: 'var(--text-secondary)' }}
          >
            Add a watched folder (including read-only Zotero/storage) to hash documents with
            BLAKE3 and build the local Tantivy full-text index.
          </p>
          <button
            type="button"
            onClick={() => setWatchOpen(true)}
            className="velix-btn cursor-pointer px-4 py-2 text-xs font-medium"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-primary-fg)',
            }}
          >
            + Watch Folder
          </button>
        </main>
      ) : (
        <div className="grid flex-1 grid-cols-1 lg:grid-cols-12">
          {/* Left 68% (8 cols) Ledger Table */}
          <div
            className="overflow-x-auto lg:col-span-8"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderRight: '1px solid var(--border-grout)',
            }}
          >
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr
                  className="font-display text-[11px] font-semibold tracking-wider"
                  style={{
                    borderBottom: '1px solid var(--border-grout)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <th className="px-4 py-2">TITLE &amp; AUTHORS</th>
                  <th className="px-3 py-2 text-right">YEAR</th>
                  <th className="px-3 py-2 text-right">PAGES</th>
                  <th className="px-3 py-2 text-right">NOTES</th>
                  <th className="px-3 py-2">HASH</th>
                  <th className="px-3 py-2">ROUTE / INDEX</th>
                </tr>
              </thead>
              <tbody>
                {visibleDocs.map((doc) => {
                  const selected = selectedDoc?.doc_hash === doc.doc_hash;
                  const isBad = doc.bad_cmap_pages > 0;
                  return (
                    <tr
                      key={doc.doc_hash}
                      onClick={() => onSelectDoc(doc)}
                      onDoubleClick={() => onOpenReader(doc)}
                      className="velix-row cursor-pointer"
                      style={{
                        backgroundColor: selected ? 'var(--bg-surface-elevated)' : 'transparent',
                        borderBottom: '1px solid var(--border-grout)',
                        borderLeft: selected ? '3px solid var(--accent-primary)' : '3px solid transparent',
                      }}
                    >
                      <td className="max-w-[360px] px-4 py-2.5">
                        <div className="truncate font-medium" title={doc.title}>
                          {doc.title}
                        </div>
                        <div
                          className="mt-0.5 truncate text-[11px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {doc.authors.join(', ')}
                        </div>
                      </td>
                      <td className="font-mono px-3 py-2.5 text-right tabular-nums">
                        {doc.year}
                      </td>
                      <td className="font-mono px-3 py-2.5 text-right tabular-nums">
                        {doc.page_count}
                      </td>
                      <td className="font-mono px-3 py-2.5 text-right tabular-nums">
                        {doc.notes_count}
                      </td>
                      <td
                        className="font-mono px-3 py-2.5 text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {doc.short_hash}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span
                          className="font-mono inline-block px-1.5 py-0.5 text-[10px] font-medium"
                          style={{
                            color: isBad ? 'var(--accent-extract)' : 'var(--accent-verified)',
                            backgroundColor: isBad
                              ? 'var(--accent-extract-bg)'
                              : 'var(--accent-verified-bg)',
                          }}
                        >
                          {formatRouteSummary(doc.bad_cmap_pages, locale)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Right 32% (4 cols) Inspector */}
          <aside
            className="flex flex-col gap-4 p-4 lg:col-span-4"
            style={{ backgroundColor: 'var(--bg-surface)' }}
            aria-label="Document Inspector"
          >
            {selectedDoc && (
              <>
                <div>
                  <div
                    className="font-mono mb-1 text-[10px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    DOI {selectedDoc.doi ?? '—'} · {selectedDoc.short_hash}
                  </div>
                  <h2 className="m-0 mb-1.5 text-sm font-semibold leading-snug">
                    {selectedDoc.title}
                  </h2>
                  <p className="m-0 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {selectedDoc.highlights_count} highlights · {selectedDoc.formulas_count} formulas ·{' '}
                    {selectedDoc.pins_count} pins
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenReader(selectedDoc)}
                    className="velix-btn mt-3 cursor-pointer px-3 py-1.5 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      color: 'var(--accent-primary-fg)',
                    }}
                  >
                    Open in Reader
                  </button>
                </div>

                {selectedDoc.bibtex && (
                  <div>
                    <div
                      className="font-display mb-1 text-[11px] font-semibold tracking-wider"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      BIBTEX
                    </div>
                    <pre
                      className="m-0 overflow-x-auto p-2.5 font-mono text-[10px] leading-relaxed"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        border: '1px solid var(--border-grout)',
                      }}
                    >
                      {selectedDoc.bibtex}
                    </pre>
                  </div>
                )}

                <div className="flex flex-1 flex-col">
                  <div className="mb-1 flex items-center justify-between">
                    <span
                      className="font-display text-[11px] font-semibold tracking-wider"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t('vault.obsidianPreview')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(obsidianMarkdown).catch(() => {});
                        toast.success('Copied Obsidian Markdown');
                      }}
                      className="cursor-pointer font-mono text-[10px] underline"
                      style={{ color: 'var(--accent-primary)' }}
                    >
                      Copy .md
                    </button>
                  </div>
                  <pre
                    className="m-0 max-h-64 overflow-auto p-2.5 font-mono text-[10px] leading-relaxed"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      border: '1px solid var(--border-grout)',
                    }}
                  >
                    {obsidianMarkdown}
                  </pre>
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      {/* Footer status */}
      <footer
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 font-mono text-[10px]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderTop: '1px solid var(--border-grout)',
          color: 'var(--text-secondary)',
        }}
      >
        <span>
          Native XY-Cut++ active · Optional PaddleOCR-VL-1.8 (0.9B · Apache-2.0) not installed —{' '}
          <button
            type="button"
            data-testid="lang-toggle"
            onClick={() => onChangeLocale?.(nextLanguage(locale))}
            className="velix-btn cursor-pointer px-1.5 py-1 font-mono text-[10px] font-semibold"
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
            className="cursor-pointer underline"
            style={{ color: 'var(--text-primary)' }}
          >
            Download or BYOK
          </button>
        </span>
        <span>Loro CRDT · BLAKE3 read-only</span>
      </footer>
      {/* + Watch Folder Dialog */}
      <Dialog.Root open={watchOpen} onOpenChange={setWatchOpen}>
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
                WATCH FOLDER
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
                if (!folderPath.trim()) return;
                onAddWatchedFolder(folderPath.trim(), folderReadOnly);
                setWatchOpen(false);
                setFolderPath('');
                setFolderReadOnly(false);
              }}
              className="flex flex-col gap-3 text-xs"
            >
              <input
                type="text"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
                placeholder="~/Papers or ~/Zotero/storage"
                className="w-full px-3 py-2 font-mono text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  border: '1px solid var(--border-grout)',
                  color: 'var(--text-primary)',
                }}
              />
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={folderReadOnly}
                  onChange={(e) => setFolderReadOnly(e.target.checked)}
                />
                <span>Read-only (e.g. Zotero/storage)</span>
              </label>
              <button
                type="submit"
                className="velix-btn cursor-pointer px-3 py-1.5 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--accent-primary-fg)',
                }}
              >
                Add Folder
              </button>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Open PDF Dialog */}
      <Dialog.Root open={openPdfOpen} onOpenChange={setOpenPdfOpen}>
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
                if (!pdfPath.trim()) return;
                onOpenPdfPath?.(pdfPath.trim());
                setOpenPdfOpen(false);
                setPdfPath('');
              }}
              className="flex flex-col gap-3"
            >
              <input
                type="text"
                value={pdfPath}
                onChange={(e) => setPdfPath(e.target.value)}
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
