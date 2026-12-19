import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { KnowledgeRadar } from '../src/components/KnowledgeRadar';
import { VaultView } from '../src/components/VaultView';
import { SettingsModal } from '../src/components/SettingsModal';
import {
  DEFAULT_SETTINGS,
  SAMPLE_ANNOTATIONS,
  SAMPLE_DOCS,
  SAMPLE_MODEL_PACKS,
  SAMPLE_WATCHED_FOLDERS,
  addWatchedFolder,
  buildObsidianPreview,
  openPdf,
} from '../src/lib/tauriBridge';
import { TileRenderer, decodeTileResponse } from '../src/lib/webglTileRenderer';
import { PrefetchScheduler } from '../src/lib/prefetchScheduler';
import type { DocumentMeta, SearchResponse } from '../src/types/velix';

describe('KnowledgeRadar (⌘K)', () => {
  const sampleResponse: SearchResponse = {
    query: 'flash attention SRAM 显存分块',
    hits: [
      {
        doc_hash: SAMPLE_DOCS[0].doc_hash,
        short_hash: SAMPLE_DOCS[0].short_hash,
        title: SAMPLE_DOCS[0].title,
        authors: SAMPLE_DOCS[0].authors,
        year: 2023,
        page: 7,
        kind: 'text',
        snippet: 'Tiling Q, K, V blocks into SRAM avoids HBM round-trips.',
        deep_link: 'velix://open?doc=b3:7d4c19&page=7',
        score: 0.98,
      },
      {
        doc_hash: SAMPLE_DOCS[1].doc_hash,
        short_hash: SAMPLE_DOCS[1].short_hash,
        title: SAMPLE_DOCS[1].title,
        authors: SAMPLE_DOCS[1].authors,
        year: 2025,
        page: 12,
        kind: 'note',
        snippet: 'SRAM 显存分块与 KV Cache 分组量化。',
        deep_link: 'velix://open?doc=b3:9e2b44&page=12',
        score: 0.91,
      },
    ],
    total_hits: 99999,
    total_docs: 1482,
    elapsed_ms: 14,
  };

  it('uses zero-animation class and supports keyboard navigation + 99,999 hits telemetry', async () => {
    const onClose = vi.fn();
    const onJump = vi.fn();
    const onSearch = vi.fn(async () => sampleResponse);

    render(
      <KnowledgeRadar
        open={true}
        onClose={onClose}
        onJump={onJump}
        onSearch={onSearch}
        initialResponse={sampleResponse}
      />
    );

    const dialog = screen.getByTestId('knowledge-radar');
    expect(dialog.className).toContain('velix-radar-instant');

    await waitFor(() => {
      expect(screen.getByTestId('radar-telemetry')).toHaveTextContent(
        '14 ms · 99,999 hits / 1,482 docs'
      );
    });

    // Move down to 2nd hit and jump via Enter
    fireEvent.keyDown(dialog, { key: 'ArrowDown' });
    fireEvent.keyDown(dialog, { key: 'Enter' });
    expect(onJump).toHaveBeenCalledWith(sampleResponse.hits[1]);
    expect(onClose).toHaveBeenCalled();
  });

  it('closes cleanly on Escape', async () => {
    const onClose = vi.fn();
    render(
      <KnowledgeRadar
        open={true}
        onClose={onClose}
        onJump={vi.fn()}
        onSearch={vi.fn(async () => sampleResponse)}
        initialResponse={sampleResponse}
      />
    );
    fireEvent.keyDown(screen.getByTestId('knowledge-radar'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('VaultView & Obsidian Export', () => {
  it('renders verbatim empty state when 0 documents are indexed', () => {
    render(
      <VaultView
        docs={[]}
        watchedFolders={[]}
        annotations={[]}
        selectedDocHash=""
        onSelectDoc={vi.fn()}
        onOpenReader={vi.fn()}
        onOpenRadar={vi.fn()}
        onOpenSettings={vi.fn()}
        onAddWatchedFolder={vi.fn()}
      />
    );
    expect(screen.getByText('No PDFs indexed yet')).toBeInTheDocument();
  });

  it('handles 120-char bilingual titles and displays Obsidian YAML + velix:// preview', () => {
    const longTitleDoc: DocumentMeta = {
      ...SAMPLE_DOCS[0],
      title:
        '大模型长上下文推理显存优化综述：Long-Context Attention Tiling, KV Cache Quantization & Sparse Routing Across Distributed H100 Clusters (2025)',
    };
    expect(longTitleDoc.title.length).toBeGreaterThan(120);

    const preview = buildObsidianPreview(longTitleDoc, SAMPLE_ANNOTATIONS);
    expect(preview).toContain('citekey: dao2023flashattention2');
    expect(preview).toContain('velix://open?doc=b3:7d4c19&page=7');

    render(
      <VaultView
        docs={[longTitleDoc]}
        watchedFolders={SAMPLE_WATCHED_FOLDERS}
        annotations={SAMPLE_ANNOTATIONS}
        selectedDocHash={longTitleDoc.doc_hash}
        onSelectDoc={vi.fn()}
        onOpenReader={vi.fn()}
        onOpenRadar={vi.fn()}
        onOpenSettings={vi.fn()}
        onAddWatchedFolder={vi.fn()}
      />
    );
    expect(screen.getByText(/Zotero\/storage.*read-only/)).toBeInTheDocument();
    expect(screen.getByText(/OBSIDIAN MARKDOWN PREVIEW/)).toBeInTheDocument();
  });
});

describe('SettingsModal dual-theme toggle', () => {
  it('switches between light, dark, and optical tint', () => {
    const onUpdateSettings = vi.fn();
    render(
      <SettingsModal
        open={true}
        onOpenChange={vi.fn()}
        settings={DEFAULT_SETTINGS}
        modelPacks={SAMPLE_MODEL_PACKS}
        onUpdateSettings={onUpdateSettings}
        onDownloadPack={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Dark (Rain Dusk)' }));
    expect(onUpdateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ theme: 'dark' })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Optical Tint' }));
    expect(onUpdateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ theme: 'optical' })
    );
  });
});

describe('WebGL2 → Canvas2D fallback & binary tile decoder', () => {
  it('decodes raw 12-byte header + RGBA8 pixels without base64', () => {
    const buf = new ArrayBuffer(12 + 2 * 2 * 4);
    const view = new DataView(buf);
    view.setUint32(0, 2, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, 420, true);
    const frame = decodeTileResponse(buf);
    expect(frame.width).toBe(2);
    expect(frame.height).toBe(2);
    expect(frame.elapsed_us).toBe(420);
    expect(frame.rgba.byteLength).toBe(16);
  });

  it('falls back cleanly to canvas2d when webgl2 is unavailable', () => {
    const canvas = document.createElement('canvas');
    const renderer = new TileRenderer(canvas);
    expect(renderer.getBackend()).toBe('canvas2d');
    renderer.dispose();
  });

  it('computes 3-page lookahead prefetch plan in scroll direction', () => {
    const scheduler = new PrefetchScheduler(3);
    const plan = scheduler.computePlan(7, 15, 1000);
    expect(plan.direction).toBe(1);
    expect(plan.pagesToPrefetch).toContain(8);
    expect(plan.pagesToPrefetch).toContain(9);
    expect(plan.pagesToPrefetch).toContain(10);
  });

  it('supports openPdf and addWatchedFolder bridge fallback in browser mode', async () => {
    const doc = await openPdf('/example/papers/Attention.pdf');
    expect(doc.title).toBe('Attention');
    expect(doc.file_path).toBe('/example/papers/Attention.pdf');

    const folder = await addWatchedFolder('/example/zotero', true);
    expect(folder.read_only).toBe(true);
    expect(folder.path).toBe('/example/zotero');
  });
});
