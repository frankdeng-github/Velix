import React, { useCallback, useEffect, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { WelcomeStage } from './components/WelcomeStage';
import { ReaderWorkbench } from './components/ReaderWorkbench';
import { KnowledgeRadar } from './components/KnowledgeRadar';
import { VaultView } from './components/VaultView';
import { SettingsModal } from './components/SettingsModal';
import { HelpModal } from './components/HelpModal';
import { UpdateModal } from './components/UpdateModal';
import { I18nProvider, formatUpdateError } from './lib/i18n';
import {
  DEFAULT_SETTINGS,
  SAMPLE_ANNOTATIONS,
  SAMPLE_DOCS,
  SAMPLE_EXTRACTION,
  SAMPLE_MODEL_PACKS,
  SAMPLE_PIN,
  SAMPLE_WATCHED_FOLDERS,
  addWatchedFolder,
  checkForUpdates,
  downloadModelPack,
  extractRegionMarkdown,
  getAppVersion,
  getSettings,
  getStartupPdfPath,
  installUpdate,
  isTauriEnv,
  listModelPacks,
  listVaultDocs,
  openPdf,
  pickFolder,
  pickPdfFile,
  renderRegionPreviewUrl,
  saveSettings,
  searchLibrary,
} from './lib/tauriBridge';
import type {
  AnnotationRecord,
  DocumentMeta,
  ExtractionResult,
  ModelPack,
  NormalizedRect,
  PinRecord,
  SearchHit,
  UpdateCheckResult,
  VelixSettings,
  ViewMode,
  WatchedFolder,
} from './types/velix';

export const App: React.FC = () => {
  const [view, setView] = useState<ViewMode>('welcome');
  const [docs, setDocs] = useState<DocumentMeta[]>([]);
  const [activeDocHash, setActiveDocHash] = useState<string>('');
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [page, setPage] = useState<number>(1);
  const [annotations, setAnnotations] = useState<AnnotationRecord[]>([]);
  const [pin, setPin] = useState<PinRecord | null>(null);
  const [pinPreviewUrl, setPinPreviewUrl] = useState<string | null>(null);
  const [extraction, setExtraction] = useState<ExtractionResult | null>(null);
  const [watchedFolders, setWatchedFolders] = useState<WatchedFolder[]>([]);
  const [modelPacks, setModelPacks] = useState<ModelPack[]>(SAMPLE_MODEL_PACKS);
  const [settings, setSettings] = useState<VelixSettings>(DEFAULT_SETTINGS);
  const [radarOpen, setRadarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [appVersion, setAppVersion] = useState('0.1.0');
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateFallbackCmd, setUpdateFallbackCmd] = useState<string | null>(null);

  const activeDoc =
    docs.find((d) => d.doc_hash === activeDocHash) ?? docs[0] ?? SAMPLE_DOCS[0];

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
  }, [settings.theme]);

  const handleOpenPdfPath = useCallback(async (path: string) => {
    try {
      const opened = await openPdf(path);
      setIsDemoMode(false);
      setDocs((prev) =>
        prev.some((d) => d.doc_hash === opened.doc_hash) ? prev : [opened, ...prev]
      );
      setActiveDocHash(opened.doc_hash);
      setPage(1);
      setPin(null);
      setPinPreviewUrl(null);
      setExtraction(null);
      setView('reader');
      toast.success(`已打开 ${opened.title}`);
    } catch {
      toast.error('打开 PDF 失败');
    }
  }, []);

  useEffect(() => {
    listVaultDocs()
      .then((loaded) => {
        if (isTauriEnv() || loaded.length > 0) {
          setDocs(isTauriEnv() ? loaded : []);
        }
      })
      .catch(() => {});
    listModelPacks().then(setModelPacks).catch(() => {});
    getAppVersion().then(setAppVersion).catch(() => {});
    getSettings()
      .then((loaded) => {
        setSettings(loaded);
        if (isTauriEnv() && loaded.auto_check_updates !== false) {
          window.setTimeout(() => {
            checkForUpdates(false)
              .then((res) => {
                if (res.has_update && !res.skipped) {
                  setUpdateInfo(res);
                  setUpdateModalOpen(true);
                }
              })
              .catch(() => {});
          }, 1500);
        }
      })
      .catch(() => {});
    if (isTauriEnv()) {
      getStartupPdfPath()
        .then((startupPath) => {
          if (startupPath) void handleOpenPdfPath(startupPath);
        })
        .catch(() => {});
    }
  }, [handleOpenPdfPath]);

  // Global keyboard shortcuts (Ctrl+K / ⌘K search, ? help)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setRadarOpen((prev) => !prev);
      } else if (
        e.key === '?' &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        setHelpOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleUpdateSettings = useCallback((next: VelixSettings) => {
    setSettings(next);
    saveSettings(next).catch(() => {});
  }, []);

  const handleCheckUpdates = useCallback(async () => {
    setCheckingUpdate(true);
    try {
      const res = await checkForUpdates(true, settings.update_endpoint);
      setUpdateInfo(res);
      if (res.has_update) {
        setUpdateModalOpen(true);
      } else if (res.error) {
        toast.error(formatUpdateError(res.error, settings.language));
      } else {
        toast.success(
          settings.language === 'en'
            ? `Up to date (v${res.current_version})`
            : `已是最新版本 v${res.current_version}`
        );
      }
    } catch {
      toast.error(settings.language === 'en' ? 'Update check failed' : '检查更新失败');
    } finally {
      setCheckingUpdate(false);
    }
  }, [settings.language, settings.update_endpoint]);

  const handleInstallUpdate = useCallback(async () => {
    if (!updateInfo) return;
    setInstallingUpdate(true);
    try {
      const res = await installUpdate(
        updateInfo.download_url,
        updateInfo.release_url,
        updateInfo.asset_name
      );
      if (res.fallback_command) setUpdateFallbackCmd(res.fallback_command);
      if (res.launched) {
        toast.success('已启动安装程序');
      } else {
        toast.info(res.message);
      }
    } catch {
      toast.error('安装更新失败');
    } finally {
      setInstallingUpdate(false);
    }
  }, [updateInfo]);

  const handleSkipVersion = useCallback(
    (version: string) => {
      handleUpdateSettings({ ...settings, skipped_version: version });
      setUpdateModalOpen(false);
    },
    [handleUpdateSettings, settings]
  );

  const handleDownloadPack = useCallback(async (packId: string) => {
    try {
      const updated = await downloadModelPack(packId);
      setModelPacks((prev) => prev.map((p) => (p.id === packId ? updated : p)));
      toast.success(`${updated.name} ready`);
    } catch {
      toast.error('下载模型包失败');
    }
  }, []);

  const handleAddWatchedFolder = useCallback(async (path?: string, readOnly = false) => {
    const target = path ?? (await pickFolder());
    if (!target) return;
    try {
      const folder = await addWatchedFolder(target, readOnly);
      setWatchedFolders((prev) => [...prev, folder]);
      const refreshed = await listVaultDocs().catch(() => []);
      if (refreshed.length > 0) setDocs(refreshed);
      toast.success(`已监视 ${folder.path}`);
    } catch {
      toast.error('添加监视文件夹失败');
    }
  }, []);

  const handlePickAndOpenPdf = useCallback(async () => {
    const picked = await pickPdfFile();
    if (picked) {
      await handleOpenPdfPath(picked);
    } else if (!isTauriEnv()) {
      toast.info('桌面端支持系统文件选择器，此处可点击下方“体验示例论文”');
    }
  }, [handleOpenPdfPath]);

  const handleTryDemo = useCallback(() => {
    setIsDemoMode(true);
    setDocs(SAMPLE_DOCS);
    setAnnotations(SAMPLE_ANNOTATIONS);
    setWatchedFolders(SAMPLE_WATCHED_FOLDERS);
    setPin(SAMPLE_PIN);
    setPinPreviewUrl(null);
    setExtraction(SAMPLE_EXTRACTION);
    setActiveDocHash(SAMPLE_DOCS[0].doc_hash);
    setPage(7);
    setView('reader');
  }, []);

  const handleToggleAutoCrop = useCallback(() => {
    setSettings((prev) => {
      const next = { ...prev, auto_crop: !prev.auto_crop };
      saveSettings(next).catch(() => {});
      return next;
    });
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
      toast.success('已保存到笔记');
    },
    [activeDoc.doc_hash, page]
  );

  const handleExtractRegion = useCallback(
    async (rect: NormalizedRect, rectLabel: string, targetPage?: number) => {
      const p = targetPage ?? page;
      try {
        const res = await extractRegionMarkdown(activeDoc.doc_hash, p, rectLabel, rect);
        setExtraction(res);
      } catch {
        toast.error('提取区域失败');
      }
    },
    [activeDoc.doc_hash, page]
  );

  const handlePinRegion = useCallback(() => {
    const rect: NormalizedRect = { x: 0.52, y: 0.52, width: 0.36, height: 0.09 };
    const deepLink = extraction?.deep_link ?? `velix://open?doc=${activeDoc.short_hash}&page=${page}`;
    setPin({
      id: `pin-${Date.now()}`,
      doc_hash: activeDoc.doc_hash,
      page,
      label: `p.${String(page).padStart(2, '0')} Region`,
      rect,
      deep_link: deepLink,
    });
    if (isTauriEnv() && !isDemoMode) {
      renderRegionPreviewUrl(activeDoc.doc_hash, page, rect)
        .then((url) => {
          if (url) setPinPreviewUrl(url);
        })
        .catch(() => {});
    }
    toast.success(`已钉住 p.${String(page).padStart(2, '0')} 区域`);
  }, [activeDoc.doc_hash, activeDoc.short_hash, extraction?.deep_link, isDemoMode, page]);

  const handleRadarJump = useCallback((hit: SearchHit) => {
    setActiveDocHash(hit.doc_hash);
    setPage(hit.page);
    setView('reader');
  }, []);

  return (
    <I18nProvider
      locale={settings.language}
      onChangeLocale={(language) => handleUpdateSettings({ ...settings, language })}
    >
      {view === 'welcome' ? (
        <WelcomeStage
          recentDocs={docs}
          onPickPdf={() => void handlePickAndOpenPdf()}
          onPickFolder={() => void handleAddWatchedFolder()}
          onOpenRecent={(doc) => {
            setIsDemoMode(false);
            setPin(null);
            setPinPreviewUrl(null);
            setExtraction(null);
            setActiveDocHash(doc.doc_hash);
            setPage(1);
            setView('reader');
          }}
          onOpenVault={() => setView('vault')}
          onOpenRadar={() => setRadarOpen(true)}
          onOpenHelp={() => setHelpOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onTryDemo={handleTryDemo}
        />
      ) : view === 'reader' ? (
        <ReaderWorkbench
          doc={activeDoc}
          page={page}
          totalDocs={isDemoMode ? 1482 : docs.length}
          annotations={annotations}
          pin={pin}
          pinPreviewUrl={pinPreviewUrl}
          extraction={extraction}
          theme={settings.theme}
          autoCrop={settings.auto_crop}
          isLivePdf={!isDemoMode && isTauriEnv()}
          isDemoMode={isDemoMode}
          onPageChange={setPage}
          onSwitchToVault={() => setView('vault')}
          onOpenRadar={() => setRadarOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenHelp={() => setHelpOpen(true)}
          onPickPdf={() => void handlePickAndOpenPdf()}
          onSaveToNotes={handleSaveToNotes}
          onUnpin={() => {
            setPin(null);
            setPinPreviewUrl(null);
          }}
          onTogglePin={() => setPin((p) => (p ? null : SAMPLE_PIN))}
          onToggleAutoCrop={handleToggleAutoCrop}
          onOpenPdfPath={(p) => void handleOpenPdfPath(p)}
          onPinRegion={handlePinRegion}
          onExtractRegion={(r, label, targetPage) => void handleExtractRegion(r, label, targetPage)}
          onCloseExtraction={() => setExtraction(null)}
        />
      ) : (
        <VaultView
          docs={docs}
          watchedFolders={watchedFolders}
          annotations={annotations}
          selectedDocHash={activeDocHash}
          onSelectDoc={(doc) => setActiveDocHash(doc.doc_hash)}
          onOpenReader={(doc) => {
            setIsDemoMode(false);
            setPin(null);
            setPinPreviewUrl(null);
            setExtraction(null);
            setActiveDocHash(doc.doc_hash);
            setPage(1);
            setView('reader');
          }}
          onOpenRadar={() => setRadarOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onAddWatchedFolder={(p, ro) => void handleAddWatchedFolder(p, ro)}
          onOpenPdfPath={(p) => void handleOpenPdfPath(p)}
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
        appVersion={appVersion}
        checkingUpdate={checkingUpdate}
        updateInfo={updateInfo}
        onCheckUpdates={() => void handleCheckUpdates()}
        onUpdateSettings={handleUpdateSettings}
        onDownloadPack={handleDownloadPack}
      />

      <UpdateModal
        open={updateModalOpen}
        onOpenChange={setUpdateModalOpen}
        updateInfo={updateInfo}
        installing={installingUpdate}
        fallbackCommand={updateFallbackCmd}
        onInstallNow={() => void handleInstallUpdate()}
        onSkipVersion={handleSkipVersion}
      />

      <HelpModal open={helpOpen} onOpenChange={setHelpOpen} />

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
