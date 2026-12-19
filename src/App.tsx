import React, { useCallback, useEffect, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { ReaderWorkbench } from './components/ReaderWorkbench';
import { KnowledgeRadar } from './components/KnowledgeRadar';
import { VaultView } from './components/VaultView';
import { SettingsModal } from './components/SettingsModal';
import { I18nProvider } from './lib/i18n';
import {
  DEFAULT_SETTINGS,
  SAMPLE_ANNOTATIONS,
  SAMPLE_DOCS,
  SAMPLE_EXTRACTION,
  SAMPLE_MODEL_PACKS,
  SAMPLE_PIN,
  SAMPLE_WATCHED_FOLDERS,
  addWatchedFolder,
  downloadModelPack,
  getSettings,
  listModelPacks,
  listVaultDocs,
  openPdf,
  saveSettings,
  searchLibrary,
} from './lib/tauriBridge';
import type {
  AnnotationRecord,
  DocumentMeta,
  ExtractionResult,
  ModelPack,
  PinRecord,
  SearchHit,
  VelixSettings,
  ViewMode,
  WatchedFolder,
} from './types/velix';

export const App: React.FC = () => {
  const [view, setView] = useState<ViewMode>('reader');
  const [docs, setDocs] = useState<DocumentMeta[]>(SAMPLE_DOCS);
  const [activeDocHash, setActiveDocHash] = useState<string>(SAMPLE_DOCS[0].doc_hash);
  const [page, setPage] = useState<number>(7);
  const [annotations, setAnnotations] = useState<AnnotationRecord[]>(SAMPLE_ANNOTATIONS);
  const [pin, setPin] = useState<PinRecord | null>(SAMPLE_PIN);
  const [extraction] = useState<ExtractionResult>(SAMPLE_EXTRACTION);
  const [watchedFolders, setWatchedFolders] = useState<WatchedFolder[]>(SAMPLE_WATCHED_FOLDERS);
  const [modelPacks, setModelPacks] = useState<ModelPack[]>(SAMPLE_MODEL_PACKS);
  const [settings, setSettings] = useState<VelixSettings>(DEFAULT_SETTINGS);
  const [radarOpen, setRadarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const activeDoc = docs.find((d) => d.doc_hash === activeDocHash) ?? docs[0];

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
  }, [settings.theme]);

  useEffect(() => {
    listVaultDocs().then((loaded) => {
      if (loaded.length > 0) setDocs(loaded);
    }).catch(() => {});
    listModelPacks().then(setModelPacks).catch(() => {});
    getSettings().then(setSettings).catch(() => {});
  }, []);

  // Global ⌘K / Ctrl+K shortcut for instant Knowledge Radar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setRadarOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleUpdateSettings = useCallback((next: VelixSettings) => {
    setSettings(next);
    saveSettings(next).catch(() => {});
  }, []);

  const handleDownloadPack = useCallback(async (packId: string) => {
    try {
      const updated = await downloadModelPack(packId);
      setModelPacks((prev) => prev.map((p) => (p.id === packId ? updated : p)));
      toast.success(`${updated.name} ready`);
    } catch {
      toast.error('Failed to download model pack');
    }
  }, []);

  const handleSaveToNotes = useCallback(
    (result: ExtractionResult) => {
      const next: AnnotationRecord = {
        id: `ann-${Date.now()}`,
        doc_hash: activeDoc.doc_hash,
        page,
        kind: result.kind === 'Table' ? 'TableExtract' : 'FormulaExtract',
        color: 'Terracotta',
        rect: { x: 0.52, y: 0.52, width: 0.36, height: 0.09 },
        text: result.latex ?? result.markdown,
        deep_link: result.deep_link,
        updated_at: new Date().toISOString(),
      };
      setAnnotations((prev) => [next, ...prev]);
      toast.success('Saved to Loro CRDT notes');
    },
    [activeDoc.doc_hash, page]
  );

  const handleRadarJump = useCallback((hit: SearchHit) => {
    setActiveDocHash(hit.doc_hash);
    setPage(hit.page);
    setView('reader');
  }, []);

  const handleAddWatchedFolder = useCallback(async (path?: string, readOnly = false) => {
    if (!path) {
      toast.info('Use desktop file picker in Tauri to add a watched folder');
      return;
    }
    try {
      const folder = await addWatchedFolder(path, readOnly);
      setWatchedFolders((prev) => [...prev, folder]);
      toast.success(`Watching ${folder.path}`);
    } catch {
      toast.error('Failed to add watched folder');
    }
  }, []);

  const handleOpenPdfPath = useCallback(async (path: string) => {
    try {
      const opened = await openPdf(path);
      setDocs((prev) => (prev.some((d) => d.doc_hash === opened.doc_hash) ? prev : [opened, ...prev]));
      setActiveDocHash(opened.doc_hash);
      setPage(1);
      setView('reader');
      toast.success(`Opened ${opened.title}`);
    } catch {
      toast.error('Failed to open PDF');
    }
  }, []);

  const handleToggleAutoCrop = useCallback(() => {
    setSettings((prev) => {
      const next = { ...prev, auto_crop: !prev.auto_crop };
      saveSettings(next).catch(() => {});
      return next;
    });
  }, []);

  const handlePinRegion = useCallback(() => {
    setPin({
      id: `pin-${Date.now()}`,
      doc_hash: activeDoc.doc_hash,
      page,
      label: `p.${String(page).padStart(2, '0')} Region`,
      rect: { x: 0.52, y: 0.52, width: 0.36, height: 0.09 },
      deep_link: extraction.deep_link,
    });
    toast.success(`Pinned region from p.${String(page).padStart(2, '0')}`);
  }, [activeDoc.doc_hash, extraction.deep_link, page]);

  return (
    <I18nProvider
      locale={settings.language}
      onChangeLocale={(language) => handleUpdateSettings({ ...settings, language })}
    >
      {view === 'reader' && activeDoc ? (
        <ReaderWorkbench
          doc={activeDoc}
          page={page}
          totalDocs={1482}
          annotations={annotations}
          pin={pin}
          extraction={extraction}
          theme={settings.theme}
          autoCrop={settings.auto_crop}
          onPageChange={setPage}
          onSwitchToVault={() => setView('vault')}
          onOpenRadar={() => setRadarOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onSaveToNotes={handleSaveToNotes}
          onUnpin={() => setPin(null)}
          onTogglePin={() => setPin((p) => (p ? null : SAMPLE_PIN))}
          onToggleAutoCrop={handleToggleAutoCrop}
          onOpenPdfPath={handleOpenPdfPath}
          onPinRegion={handlePinRegion}
        />
      ) : (
        <VaultView
          docs={docs}
          watchedFolders={watchedFolders}
          annotations={annotations}
          selectedDocHash={activeDocHash}
          onSelectDoc={(doc) => setActiveDocHash(doc.doc_hash)}
          onOpenReader={(doc) => {
            setActiveDocHash(doc.doc_hash);
            setPage(1);
            setView('reader');
          }}
          onOpenRadar={() => setRadarOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onAddWatchedFolder={handleAddWatchedFolder}
          onOpenPdfPath={handleOpenPdfPath}
        />
      )}

      <KnowledgeRadar
        open={radarOpen}
        onClose={() => setRadarOpen(false)}
        onJump={handleRadarJump}
        onSearch={searchLibrary}
      />

      <SettingsModal
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
        modelPacks={modelPacks}
        onUpdateSettings={handleUpdateSettings}
        onDownloadPack={handleDownloadPack}
      />

      <Toaster
        position="bottom-left"
        theme={settings.theme === 'light' ? 'light' : 'dark'}
        toastOptions={{
          style: {
            borderRadius: '0px',
            border: '1px solid var(--border-grout)',
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)',
          },
        }}
      />
    </I18nProvider>
  );
};

export default App;
