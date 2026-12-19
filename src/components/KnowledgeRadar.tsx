import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Search } from 'lucide-react';
import type { SearchHit, SearchResponse } from '../types/velix';

interface KnowledgeRadarProps {
  open: boolean;
  onClose: () => void;
  onJump: (hit: SearchHit) => void;
  onSearch: (query: string, notesOnly: boolean) => Promise<SearchResponse>;
  initialResponse?: SearchResponse;
}

/**
 * Global Knowledge Radar (⌘K / Ctrl+K).
 * STRICTLY 0ms zero animation per DESIGN.md Part B (100+/day high-frequency action).
 */
export const KnowledgeRadar: React.FC<KnowledgeRadarProps> = ({
  open,
  onClose,
  onJump,
  onSearch,
  initialResponse,
}) => {
  const [query, setQuery] = useState('flash attention SRAM 显存分块');
  const [notesOnly, setNotesOnly] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [response, setResponse] = useState<SearchResponse>(
    initialResponse ?? {
      query: '',
      hits: [],
      total_hits: 0,
      total_docs: 1482,
      elapsed_ms: 0,
    }
  );
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    let cancelled = false;
    onSearch(query, notesOnly).then((res) => {
      if (!cancelled) {
        setResponse(res);
        setActiveIndex(0);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, query, notesOnly, onSearch]);

  if (!open) return null;

  const activeHit = response.hits[activeIndex] ?? response.hits[0];

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (response.hits.length ? (i + 1) % response.hits.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) =>
        response.hits.length ? (i - 1 + response.hits.length) % response.hits.length : 0
      );
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      setNotesOnly((prev) => !prev);
      return;
    }
    if (e.key === 'Enter' && activeHit) {
      e.preventDefault();
      if (e.shiftKey) {
        navigator.clipboard?.writeText(activeHit.deep_link).catch(() => {});
        toast.success(`Copied ${activeHit.deep_link}`);
      } else {
        onJump(activeHit);
        onClose();
      }
    }
  };

  return (
    <div
      className="velix-radar-instant fixed inset-0 z-50 flex items-start justify-center px-4 pt-16"
      style={{ backgroundColor: 'var(--overlay-backdrop)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Global Knowledge Radar"
      data-testid="knowledge-radar"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        className="velix-radar-instant flex w-full max-w-[820px] flex-col rounded-[2px]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-grout)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Search Input + Live Telemetry */}
        <div
          className="flex items-center gap-3 px-4 py-3"
          style={{ borderBottom: '1px solid var(--border-grout)' }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search PDFs, formulas, notes (EN + 中文)..."
            className="w-full bg-transparent text-sm outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <span
            className="font-display shrink-0 text-xs font-semibold tabular-nums"
            style={{ color: 'var(--text-secondary)' }}
            data-testid="radar-telemetry"
          >
            {response.elapsed_ms} ms · {response.total_hits.toLocaleString()} hits /{' '}
            {response.total_docs.toLocaleString()} docs
          </span>
        </div>

        {/* Filter Bar */}
        <div
          className="flex flex-wrap items-center gap-2 px-4 py-1.5 text-[11px]"
          style={{
            borderBottom: '1px solid var(--border-grout)',
            color: 'var(--text-secondary)',
          }}
        >
          <button
            type="button"
            onClick={() => setNotesOnly(false)}
            className="cursor-pointer px-2 py-0.5 font-medium"
            style={{
              backgroundColor: !notesOnly ? 'var(--accent-primary)' : 'transparent',
              color: !notesOnly ? 'var(--accent-primary-fg)' : 'var(--text-secondary)',
            }}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setNotesOnly(true)}
            className="cursor-pointer px-2 py-0.5 font-medium"
            style={{
              backgroundColor: notesOnly ? 'var(--accent-primary)' : 'transparent',
              color: notesOnly ? 'var(--accent-primary-fg)' : 'var(--text-secondary)',
            }}
          >
            Notes only
          </button>
          <span className="font-mono px-1">author:</span>
          <span className="font-mono px-1">year:</span>
        </div>

        {/* Split Hit List + Instant Context Preview */}
        <div className="grid min-h-[280px] grid-cols-1 md:grid-cols-12">
          <ul
            className="m-0 max-h-[340px] list-none overflow-y-auto p-0 md:col-span-7"
            style={{ borderRight: '1px solid var(--border-grout)' }}
            role="listbox"
          >
            {response.hits.length === 0 ? (
              <li className="px-4 py-10 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                No matches found.
              </li>
            ) : (
              response.hits.map((hit, idx) => {
                const selected = idx === activeIndex;
                return (
                  <li
                    key={`${hit.doc_hash}-${hit.page}-${idx}`}
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      setActiveIndex(idx);
                    }}
                    onDoubleClick={() => {
                      onJump(hit);
                      onClose();
                    }}
                    className="cursor-pointer px-4 py-2.5"
                    style={{
                      backgroundColor: selected ? 'var(--bg-surface-elevated)' : 'transparent',
                      borderBottom: '1px solid var(--border-grout)',
                      borderLeft: selected ? '3px solid var(--accent-primary)' : '3px solid transparent',
                    }}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-xs font-medium">{hit.title}</span>
                      {hit.kind === 'note' && (
                        <span
                          className="font-mono shrink-0 px-1 py-0.5 text-[9px] font-medium"
                          style={{
                            backgroundColor: 'var(--accent-pin-bg)',
                            color: 'var(--accent-pin)',
                          }}
                        >
                          NOTE
                        </span>
                      )}
                    </div>
                    <div
                      className="mt-0.5 font-mono text-[10px]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {hit.authors.join(', ')} · {hit.year} · p.{String(hit.page).padStart(2, '0')}
                    </div>
                  </li>
                );
              })
            )}
          </ul>

          {/* Right Preview */}
          <div className="flex flex-col justify-between p-4 md:col-span-5">
            {activeHit ? (
              <>
                <div>
                  <div
                    className="font-mono mb-2 text-[10px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {activeHit.short_hash} · p.{String(activeHit.page).padStart(2, '0')}
                  </div>
                  <h3 className="m-0 mb-2 text-xs font-semibold leading-snug">
                    {activeHit.title}
                  </h3>
                  <p
                    className="m-0 max-w-[65ch] text-xs leading-relaxed"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {activeHit.snippet}
                  </p>
                </div>
                <div className="mt-4 flex flex-col gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      onJump(activeHit);
                      onClose();
                    }}
                    className="velix-btn cursor-pointer px-3 py-1.5 text-left font-medium"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      color: 'var(--accent-primary-fg)',
                    }}
                  >
                    Jump to p.{String(activeHit.page).padStart(2, '0')} (↵)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeHit.deep_link).catch(() => {});
                      toast.success(`Copied ${activeHit.deep_link}`);
                    }}
                    className="velix-btn cursor-pointer px-3 py-1.5 text-left font-mono text-[10px]"
                    style={{
                      border: '1px solid var(--border-grout)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Copy velix:// link (⇧↵)
                  </button>
                </div>
              </>
            ) : (
              <p className="m-0 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Select a result to preview context.
              </p>
            )}
          </div>
        </div>

        {/* Bottom Shortcut Strip */}
        <div
          className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 font-mono text-[10px]"
          style={{
            borderTop: '1px solid var(--border-grout)',
            color: 'var(--text-secondary)',
          }}
        >
          <span>↵ Jump</span>
          <span>⇧↵ Copy deep link</span>
          <span>Tab Notes only</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
};
