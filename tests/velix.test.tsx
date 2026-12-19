import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { KnowledgeRadar } from '../src/components/KnowledgeRadar';
import { VaultView } from '../src/components/VaultView';
import { ReaderWorkbench } from '../src/components/ReaderWorkbench';
import { SettingsModal } from '../src/components/SettingsModal';
import { WelcomeStage } from '../src/components/WelcomeStage';
import { HelpModal } from '../src/components/HelpModal';
import { UpdateModal } from '../src/components/UpdateModal';
import {
  I18nProvider,
  formatModelPackRole,
  formatRouteSummary,
  formatUpdateError,
  nextLanguage,
  translate,
} from '../src/lib/i18n';
import {
  DEFAULT_SETTINGS,
  SAMPLE_ANNOTATIONS,
  SAMPLE_DOCS,
  SAMPLE_EXTRACTION,
  SAMPLE_MODEL_PACKS,
  SAMPLE_PIN,
  SAMPLE_WATCHED_FOLDERS,
  addWatchedFolder,
  buildObsidianPreview,
  flattenOutline,
  normalizeModelPackFromRust,
  normalizeSearchHit,
  normalizeSettingsFromRust,
  openPdf,
  serializeSettingsForRust,
} from '../src/lib/tauriBridge';
import { computePageMetrics, computeVisiblePageRange } from '../src/lib/pageLayout';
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

    expect(
      screen.getByRole('button', { name: 'Create Desktop Shortcut' })
    ).toBeInTheDocument();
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

  it('normalizes Rust search hits and settings DTOs cleanly', () => {
    const hit = normalizeSearchHit({
      doc_hash: '7d4c19a8f2e10b66c3d4e5f6a7b8c9d0',
      title: 'FlashAttention-2',
      authors: 'Tri Dao, Second Author',
      year: 2023,
      page_index: 6,
      kind: 'note',
      snippet: 'Deferred rescaling',
      score: 0.95,
    });
    expect(hit.authors).toEqual(['Tri Dao', 'Second Author']);
    expect(hit.page).toBe(7);
    expect(hit.deep_link).toBe('velix://open?doc=b3:7d4c19&page=7');

    const settings = normalizeSettingsFromRust({
      theme: 'paper',
      auto_crop_default: true,
      byok_endpoint: 'https://example.com/v1',
      byok_model: 'gpt-4o-mini',
      byok_api_key: null,
      obsidian_export_folder: '~/Obsidian/Papers',
    });
    expect(settings.theme).toBe('light');
    expect(settings.auto_crop).toBe(true);
    const back = serializeSettingsForRust(settings);
    expect(back.theme).toBe('paper');
    expect(back.auto_crop_default).toBe(true);
  });

  it('draws fullscreen quad with drawArrays on WebGL2 cache miss and cache hit', () => {
    const drawArrays = vi.fn();
    const texImage2D = vi.fn();
    const viewport = vi.fn();
    const fakeGl = {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      COMPILE_STATUS: 3,
      LINK_STATUS: 4,
      ARRAY_BUFFER: 5,
      STATIC_DRAW: 6,
      FLOAT: 7,
      TEXTURE_2D: 8,
      TEXTURE_MIN_FILTER: 9,
      TEXTURE_MAG_FILTER: 10,
      TEXTURE_WRAP_S: 11,
      TEXTURE_WRAP_T: 12,
      LINEAR: 13,
      CLAMP_TO_EDGE: 14,
      RGBA: 15,
      UNSIGNED_BYTE: 16,
      TRIANGLES: 17,
      createShader: () => ({}),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: () => true,
      deleteShader: vi.fn(),
      createProgram: () => ({}),
      attachShader: vi.fn(),
      linkProgram: vi.fn(),
      getProgramParameter: () => true,
      deleteProgram: vi.fn(),
      createBuffer: () => ({}),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
      getAttribLocation: () => 0,
      enableVertexAttribArray: vi.fn(),
      vertexAttribPointer: vi.fn(),
      createTexture: () => ({}),
      bindTexture: vi.fn(),
      texParameteri: vi.fn(),
      texImage2D,
      viewport,
      useProgram: vi.fn(),
      drawArrays,
      deleteTexture: vi.fn(),
      deleteBuffer: vi.fn(),
    };

    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockImplementation((id: string) =>
      id === 'webgl2' ? (fakeGl as unknown as WebGL2RenderingContext) : null
    );

    const renderer = new TileRenderer(canvas);
    expect(renderer.getBackend()).toBe('webgl2');

    const frame = { width: 4, height: 4, elapsed_us: 100, rgba: new Uint8Array(64) };
    renderer.uploadAndDrawTile('p1', frame);
    expect(texImage2D).toHaveBeenCalledTimes(1);
    expect(viewport).toHaveBeenCalledWith(0, 0, 4, 4);
    expect(drawArrays).toHaveBeenCalledWith(17, 0, 6);

    // Cache hit should still draw quad without re-uploading texture
    renderer.uploadAndDrawTile('p1', frame);
    expect(texImage2D).toHaveBeenCalledTimes(1);
    expect(drawArrays).toHaveBeenCalledTimes(2);
    renderer.dispose();
  });

  it('opens ReaderWorkbench Open PDF dialog and triggers Pin Region', () => {
    const onOpenPdfPath = vi.fn();
    const onPinRegion = vi.fn();
    render(
      <ReaderWorkbench
        doc={SAMPLE_DOCS[0]}
        page={7}
        totalDocs={1482}
        annotations={SAMPLE_ANNOTATIONS}
        pin={SAMPLE_PIN}
        extraction={SAMPLE_EXTRACTION}
        theme="light"
        autoCrop={true}
        onPageChange={vi.fn()}
        onSwitchToVault={vi.fn()}
        onOpenRadar={vi.fn()}
        onOpenSettings={vi.fn()}
        onSaveToNotes={vi.fn()}
        onUnpin={vi.fn()}
        onTogglePin={vi.fn()}
        onOpenPdfPath={onOpenPdfPath}
        onPinRegion={onPinRegion}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Pin Region' }));
    expect(onPinRegion).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Open PDF' }));
    fireEvent.change(screen.getByPlaceholderText('/path/to/paper.pdf'), {
      target: { value: '/papers/flash.pdf' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpenPdfPath).toHaveBeenCalledWith('/papers/flash.pdf');
  });

  it('opens VaultView + Watch Folder dialog and submits read-only folder', () => {
    const onAddWatchedFolder = vi.fn();
    render(
      <VaultView
        docs={SAMPLE_DOCS}
        watchedFolders={SAMPLE_WATCHED_FOLDERS}
        annotations={SAMPLE_ANNOTATIONS}
        selectedDocHash={SAMPLE_DOCS[0].doc_hash}
        onSelectDoc={vi.fn()}
        onOpenReader={vi.fn()}
        onOpenRadar={vi.fn()}
        onOpenSettings={vi.fn()}
        onAddWatchedFolder={onAddWatchedFolder}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '+ Watch Folder' }));
    fireEvent.change(screen.getByPlaceholderText('~/Papers or ~/Zotero/storage'), {
      target: { value: '/data/zotero' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Add Folder' }));
    expect(onAddWatchedFolder).toHaveBeenCalledWith('/data/zotero', true);
  });

  it('supports zh-CN default, zh-en layered bilingual, and language cycle', () => {
    expect(DEFAULT_SETTINGS.language).toBe('zh-CN');
    expect(nextLanguage('zh-CN')).toBe('zh-en');
    expect(nextLanguage('zh-en')).toBe('en');
    expect(nextLanguage('en')).toBe('zh-CN');

    expect(translate('zh-CN', 'nav.reader')).toBe('阅读');
    expect(translate('zh-en', 'nav.reader')).toBe('阅读 Reader');
    expect(translate('en', 'nav.reader')).toBe('Reader');

    expect(formatRouteSummary(0, 'zh-CN')).toBe('原生干净文本');
    expect(formatRouteSummary(2, 'zh-en')).toBe('2p Bad CMap → 视觉 Visual');
    expect(formatRouteSummary(2, 'en')).toBe('2p Bad CMap → Visual');

    const legacy = normalizeSettingsFromRust({
      theme: 'paper',
      auto_crop_default: true,
    });
    expect(legacy.language).toBe('zh-CN');
  });

  it('renders WelcomeStage in zh-CN by default and triggers try-demo-btn', () => {
    const onTryDemo = vi.fn();
    render(
      <I18nProvider locale="zh-CN">
        <WelcomeStage
          recentDocs={[]}
          onPickPdf={vi.fn()}
          onPickFolder={vi.fn()}
          onOpenRecent={vi.fn()}
          onOpenVault={vi.fn()}
          onOpenRadar={vi.fn()}
          onOpenHelp={vi.fn()}
          onOpenSettings={vi.fn()}
          onTryDemo={onTryDemo}
        />
      </I18nProvider>
    );
    expect(screen.getByText('选择本地 PDF 文件')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('try-demo-btn'));
    expect(onTryDemo).toHaveBeenCalledTimes(1);
  });

  it('renders HelpModal shortcut reference', () => {
    render(
      <I18nProvider locale="zh-CN">
        <HelpModal open={true} onOpenChange={vi.fn()} />
      </I18nProvider>
    );
    expect(screen.getByText('使用帮助与快捷键')).toBeInTheDocument();
    expect(screen.getByText('Ctrl+K / ⌘K')).toBeInTheDocument();
  });

  it('mounts real pdf-canvas without FlashAttention-2 or extract dock when isLivePdf and extraction=null', () => {
    render(
      <I18nProvider locale="zh-CN">
        <ReaderWorkbench
          doc={{
            ...SAMPLE_DOCS[0],
            title: 'Real User Document',
            authors: ['Local Author'],
          }}
          page={1}
          totalDocs={1}
          annotations={[]}
          pin={null}
          extraction={null}
          theme="light"
          autoCrop={false}
          isLivePdf={true}
          onPageChange={vi.fn()}
          onSwitchToVault={vi.fn()}
          onOpenRadar={vi.fn()}
          onOpenSettings={vi.fn()}
          onSaveToNotes={vi.fn()}
          onUnpin={vi.fn()}
          onTogglePin={vi.fn()}
        />
      </I18nProvider>
    );
    expect(screen.getByTestId('pdf-canvas')).toBeInTheDocument();
    expect(screen.queryByText(/FlashAttention-2/)).not.toBeInTheDocument();
    expect(screen.queryByText(/复制 Markdown/)).not.toBeInTheDocument();
    expect(screen.getByText('阅读')).toBeInTheDocument();
  });

  it('virtualizes 198-page layout window and tracks activePage on scroll', () => {
    const { layouts, totalHeight } = computePageMetrics(198, undefined, 760);
    expect(layouts).toHaveLength(198);
    expect(totalHeight).toBeGreaterThan(198 * 1000);

    const winTop = computeVisiblePageRange(layouts, 0, 800, 2);
    expect(winTop.activePage).toBe(1);
    expect(winTop.endIndex - winTop.startIndex + 1).toBeLessThanOrEqual(8);

    const page42Top = layouts[41].top;
    const win42 = computeVisiblePageRange(layouts, page42Top, 800, 2);
    expect(win42.activePage).toBe(42);
    expect(win42.endIndex - win42.startIndex + 1).toBeLessThanOrEqual(8);
  });

  it('flattens nested outline items and skips null page_index', () => {
    const flat = flattenOutline([
      {
        title: 'Part I',
        page_index: null,
        children: [
          { title: 'Chapter 1', page_index: 0, children: [] },
          { title: 'Chapter 2', page_index: 9, children: [] },
        ],
      },
    ]);
    expect(flat).toEqual([
      { title: 'Part I', page: 1, level: 1 },
      { title: 'Chapter 1', page: 1, level: 2 },
      { title: 'Chapter 2', page: 10, level: 2 },
    ]);
  });

  it('renders continuous scroll track for 198-page live PDF and supports page jump', () => {
    const onPageChange = vi.fn();
    render(
      <I18nProvider locale="zh-CN">
        <ReaderWorkbench
          doc={{
            ...SAMPLE_DOCS[0],
            title: 'Long Monograph',
            page_count: 198,
          }}
          page={1}
          totalDocs={1}
          annotations={[]}
          pin={null}
          extraction={null}
          theme="light"
          autoCrop={false}
          isLivePdf={true}
          onPageChange={onPageChange}
          onSwitchToVault={vi.fn()}
          onOpenRadar={vi.fn()}
          onOpenSettings={vi.fn()}
          onSaveToNotes={vi.fn()}
          onUnpin={vi.fn()}
          onTogglePin={vi.fn()}
        />
      </I18nProvider>
    );

    expect(screen.getByTestId('pdf-scroll-track')).toBeInTheDocument();
    expect(screen.getByTestId('pdf-page-1')).toBeInTheDocument();
    expect(screen.getByTestId('pdf-page-2')).toBeInTheDocument();
    expect(screen.getByTestId('pdf-page-3')).toBeInTheDocument();

    const jumpInput = screen.getByTestId('page-jump-input');
    fireEvent.change(jumpInput, { target: { value: '42' } });
    fireEvent.keyDown(jumpInput, { key: 'Enter' });
    expect(onPageChange).toHaveBeenCalledWith(42);
  });

  it('renders UpdateModal and handles install and skip version', () => {
    const onInstallNow = vi.fn();
    const onSkipVersion = vi.fn();
    render(
      <I18nProvider locale="zh-CN">
        <UpdateModal
          open={true}
          onOpenChange={vi.fn()}
          updateInfo={{
            has_update: true,
            skipped: false,
            current_version: '0.1.0',
            latest_version: '0.2.0',
            release_notes: 'Faster scrolling',
          }}
          fallbackCommand="sudo dnf install -y ./Velix.rpm"
          onInstallNow={onInstallNow}
          onSkipVersion={onSkipVersion}
        />
      </I18nProvider>
    );

    expect(screen.getByTestId('update-modal')).toBeInTheDocument();
    expect(screen.getByText(/v0\.2\.0/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '立即更新' }));
    expect(onInstallNow).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '跳过此版本' }));
    expect(onSkipVersion).toHaveBeenCalledWith('0.2.0');
  });

  it('normalizes Rust ModelPack display_name and localizes roles & 403 update errors', () => {
    const pack = normalizeModelPackFromRust({
      id: 'rt-doclayout-v3',
      display_name: 'RT-DocLayout V3',
      size_label: '33M',
      license: 'Apache-2.0',
    });
    expect(pack.name).toBe('RT-DocLayout V3');
    expect(formatModelPackRole('rt-doclayout-v3', '', 'zh-CN')).toBe('版面与阅读顺序检测');
    expect(formatUpdateError('HTTP status code 403', 'zh-CN')).toContain('403');
  });

  it('defaults update_endpoint to GitHub Releases and migrates legacy loopback URL', () => {
    expect(DEFAULT_SETTINGS.update_endpoint).toBe(
      'https://api.github.com/repos/frankdeng-github/Velix/releases/latest'
    );
    const migrated = normalizeSettingsFromRust({
      theme: 'paper',
      auto_crop_default: true,
      update_endpoint: 'http://127.0.0.1:13000/api/v1/repos/frank/Velix/releases/latest',
    });
    expect(migrated.update_endpoint).toBe(
      'https://api.github.com/repos/frankdeng-github/Velix/releases/latest'
    );
    const custom = normalizeSettingsFromRust({
      theme: 'paper',
      auto_crop_default: true,
      update_endpoint: 'file:///custom/latest.json',
    });
    expect(custom.update_endpoint).toBe('file:///custom/latest.json');
  });
});
