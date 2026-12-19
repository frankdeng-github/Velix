import React from 'react';
import { FolderOpen, FileUp, HelpCircle, Search, Settings } from 'lucide-react';
import { LANGUAGE_BADGE, nextLanguage, useI18n } from '../lib/i18n';
import type { DocumentMeta } from '../types/velix';

interface WelcomeStageProps {
  recentDocs: DocumentMeta[];
  isDraggingFile?: boolean;
  onPickPdf: () => void;
  onPickFolder: () => void;
  onOpenRecent: (doc: DocumentMeta) => void;
  onOpenVault: () => void;
  onOpenRadar: () => void;
  onOpenHelp: () => void;
  onOpenSettings: () => void;
  onTryDemo: () => void;
}

export const WelcomeStage: React.FC<WelcomeStageProps> = ({
  recentDocs,
  isDraggingFile = false,
  onPickPdf,
  onPickFolder,
  onOpenRecent,
  onOpenVault,
  onOpenRadar,
  onOpenHelp,
  onOpenSettings,
  onTryDemo,
}) => {
  const { locale, onChangeLocale } = useI18n();

  const copy =
    locale === 'en'
      ? {
          vault: 'Vault',
          search: 'Search (Ctrl+K)',
          help: 'Help',
          headline: 'Open a local PDF to start reading & extracting',
          sub: 'All hashing, search indexing, and notes stay on your device.',
          openPdf: 'Choose local PDF file',
          openFolder: 'Import literature folder (Zotero supported)',
          recent: 'Recent documents',
          tryDemo: 'No PDF handy? Try the sample paper',
          steps: [
            ['1. Open or Drop', 'Drop any PDF here or pick a local folder.'],
            ['2. Box-Select → MD', 'Press X and drag over formulas or tables.'],
            ['3. Instant Search', 'Press Ctrl+K / ⌘K for EN+CJK full-text radar.'],
          ],
        }
      : locale === 'zh-en'
        ? {
            vault: '书库 Vault',
            search: '搜索 Search (Ctrl+K)',
            help: '帮助 Help',
            headline: '打开本地 PDF 开始阅读与提取 / Open a local PDF',
            sub: '哈希、全文索引与笔记全部保存在本地设备。',
            openPdf: '选择本地 PDF 文件 / Choose PDF',
            openFolder: '导入文献文件夹 / Import folder (Zotero)',
            recent: '最近打开 / Recent',
            tryDemo: '没有手头 PDF？点此体验示例论文 / Try sample paper',
            steps: [
              ['1. 打开或拖入 / Open', '拖入 PDF 或选择本地文件夹。'],
              ['2. 框选转 MD / Extract', '按 X 框选公式或表格提取为 Markdown。'],
              ['3. 毫秒搜索 / Search', '按 Ctrl+K / ⌘K 全局检索中英文内容。'],
            ],
          }
        : {
            vault: '书库',
            search: '搜索 (Ctrl+K)',
            help: '使用帮助',
            headline: '打开本地 PDF，开始阅读与提取',
            sub: '文件哈希、全文索引与所有笔记均保存在本地设备。',
            openPdf: '选择本地 PDF 文件',
            openFolder: '导入文献文件夹（支持 Zotero）',
            recent: '最近文档',
            tryDemo: '没有手头 PDF？点此体验示例论文',
            steps: [
              ['1. 打开或拖入', '将 PDF 拖入窗口或选择本地文件夹。'],
              ['2. 框选转 Markdown', '按 X 拖拽框选公式、表格或段落。'],
              ['3. 毫秒级全局搜索', '按 Ctrl+K / ⌘K 检索中英文正文与笔记。'],
            ],
          };

  return (
    <div
      className="flex min-h-[100dvh] w-full flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Clean top bar */}
      <header
        className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-grout)',
        }}
      >
        <div className="flex items-center gap-3">
          <span className="font-display text-sm font-bold tracking-wider">VELIX</span>
          {recentDocs.length > 0 && (
            <button
              type="button"
              onClick={onOpenVault}
              className="velix-btn cursor-pointer px-1.5 py-0.5"
              style={{ color: 'var(--text-secondary)' }}
            >
              {copy.vault} ({recentDocs.length})
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenRadar}
            className="velix-btn flex cursor-pointer items-center gap-1 px-2 py-1"
            style={{ border: '1px solid var(--border-grout)', color: 'var(--text-primary)' }}
          >
            <Search className="h-3 w-3" aria-hidden="true" />
            <span>{copy.search}</span>
          </button>
          <button
            type="button"
            onClick={onOpenHelp}
            className="velix-btn flex cursor-pointer items-center gap-1 px-2 py-1"
            style={{ border: '1px solid var(--border-grout)', color: 'var(--text-secondary)' }}
            aria-label={copy.help}
          >
            <HelpCircle className="h-3 w-3" aria-hidden="true" />
            <span className="hidden sm:inline">{copy.help}</span>
          </button>
          <button
            type="button"
            data-testid="lang-toggle"
            onClick={() => onChangeLocale?.(nextLanguage(locale))}
            className="velix-btn cursor-pointer px-1.5 py-1 font-mono text-[10px] font-semibold"
            style={{ border: '1px solid var(--border-grout)', color: 'var(--text-primary)' }}
            aria-label="Toggle language"
          >
            {LANGUAGE_BADGE[locale]}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="velix-btn cursor-pointer p-1.5"
            style={{ border: '1px solid var(--border-grout)', color: 'var(--text-secondary)' }}
            aria-label="Settings"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Center architectural drop zone */}
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-6 py-12 text-center">
        <div
          className="chamfer-45 flex w-full flex-col items-center px-8 py-12"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: isDraggingFile
              ? '2px solid var(--accent-extract)'
              : '1px solid var(--border-grout)',
          }}
        >
          <h1 className="font-display mb-2 text-2xl font-bold tracking-tight">
            {copy.headline}
          </h1>
          <p className="mb-7 max-w-md text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {copy.sub}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onPickPdf}
              className="velix-btn flex cursor-pointer items-center gap-2 px-5 py-2.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-primary-fg)',
              }}
            >
              <FileUp className="h-4 w-4" aria-hidden="true" />
              {copy.openPdf}
            </button>
            <button
              type="button"
              onClick={onPickFolder}
              className="velix-btn flex cursor-pointer items-center gap-2 px-5 py-2.5 text-xs font-medium"
              style={{
                border: '1px solid var(--border-grout)',
                color: 'var(--text-primary)',
                backgroundColor: 'var(--bg-canvas)',
              }}
            >
              <FolderOpen className="h-4 w-4" aria-hidden="true" />
              {copy.openFolder}
            </button>
          </div>
        </div>

        {/* 3-step quick start */}
        <div className="mt-6 grid w-full grid-cols-1 gap-2 sm:grid-cols-3">
          {copy.steps.map(([title, desc]) => (
            <div
              key={title}
              className="p-3 text-left"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-grout)',
              }}
            >
              <div className="mb-1 text-xs font-semibold">{title}</div>
              <div className="text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                {desc}
              </div>
            </div>
          ))}
        </div>

        {/* Recent real docs (only shown when non-empty) */}
        {recentDocs.length > 0 && (
          <div className="mt-6 w-full text-left">
            <div
              className="font-display mb-2 text-[11px] font-semibold tracking-wider"
              style={{ color: 'var(--text-secondary)' }}
            >
              {copy.recent}
            </div>
            <div style={{ border: '1px solid var(--border-grout)', backgroundColor: 'var(--bg-surface)' }}>
              {recentDocs.slice(0, 5).map((doc, idx) => (
                <button
                  key={doc.doc_hash}
                  type="button"
                  onClick={() => onOpenRecent(doc)}
                  className="velix-row flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-xs"
                  style={{
                    borderBottom:
                      idx < Math.min(recentDocs.length, 5) - 1
                        ? '1px solid var(--border-grout)'
                        : 'none',
                  }}
                >
                  <span className="truncate font-medium">{doc.title}</span>
                  <span className="font-mono ml-3 shrink-0 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                    {doc.page_count}p · {doc.short_hash}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Quiet bottom demo link */}
        <button
          type="button"
          data-testid="try-demo-btn"
          onClick={onTryDemo}
          className="mt-8 cursor-pointer text-xs underline underline-offset-4"
          style={{ color: 'var(--text-secondary)' }}
        >
          {copy.tryDemo}
        </button>
      </main>
    </div>
  );
};
