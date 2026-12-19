import React, { createContext, useContext, useEffect } from 'react';
import type { LanguageMode } from '../types/velix';

export type { LanguageMode };

export const LANGUAGE_CYCLE: readonly LanguageMode[] = ['zh-CN', 'zh-en', 'en'];

export const LANGUAGE_BADGE: Record<LanguageMode, string> = {
  'zh-CN': '中',
  'zh-en': '双',
  en: 'EN',
};

export function nextLanguage(current: LanguageMode): LanguageMode {
  const idx = LANGUAGE_CYCLE.indexOf(current);
  return LANGUAGE_CYCLE[(idx + 1) % LANGUAGE_CYCLE.length];
}

export type MessageKey =
  | 'nav.reader'
  | 'nav.vault'
  | 'nav.search'
  | 'nav.openPdf'
  | 'nav.settings'
  | 'reader.autoCrop'
  | 'reader.fullBleed'
  | 'reader.outline'
  | 'reader.outlineEmpty'
  | 'reader.notes'
  | 'reader.notesEmpty'
  | 'reader.pageJumpHint'
  | 'reader.boxToMd'
  | 'reader.tabFormula'
  | 'reader.tabTable'
  | 'reader.tabQuote'
  | 'reader.extractEmpty'
  | 'reader.quickJump'
  | 'reader.demoBadge'
  | 'common.open'
  | 'reader.pinned'
  | 'reader.jump'
  | 'reader.unpin'
  | 'reader.extract'
  | 'reader.copyMarkdown'
  | 'reader.pinRegion'
  | 'reader.saveToNotes'
  | 'reader.copyPng'
  | 'radar.placeholder'
  | 'radar.all'
  | 'radar.notesOnly'
  | 'radar.empty'
  | 'radar.shortcuts'
  | 'vault.allFolders'
  | 'vault.watchFolder'
  | 'vault.emptyTitle'
  | 'vault.emptyBody'
  | 'vault.colTitle'
  | 'vault.colYear'
  | 'vault.colPages'
  | 'vault.colNotes'
  | 'vault.colHash'
  | 'vault.colRoute'
  | 'vault.openInReader'
  | 'vault.obsidianPreview'
  | 'vault.copyMd'
  | 'settings.title'
  | 'settings.language'
  | 'settings.appearance'
  | 'settings.desktop'
  | 'settings.createShortcut'
  | 'settings.obsidianDir'
  | 'settings.byokTitle'
  | 'settings.apiKeyPlaceholder'
  | 'settings.shortcutCreated'
  | 'settings.shortcutFailed'
  | 'settings.modelPacksTitle'
  | 'settings.download'
  | 'settings.installed'
  | 'update.title'
  | 'update.sectionTitle'
  | 'update.currentVersion'
  | 'update.autoCheck'
  | 'update.endpointLabel'
  | 'update.endpointHint'
  | 'update.resetEndpoint'
  | 'update.checkNow'
  | 'update.checking'
  | 'update.upToDate'
  | 'update.available'
  | 'update.installNow'
  | 'update.installing'
  | 'update.remindLater'
  | 'update.skipVersion'
  | 'update.noNotes'
  | 'update.checkFailed'
  | 'update.launched'
  | 'update.manualHint'
  | 'update.copyCmd';

export const MESSAGES: Record<LanguageMode, Record<MessageKey, string>> = {
  'zh-CN': {
    'nav.reader': '阅读',
    'nav.vault': '库',
    'nav.search': '⌘K 搜索',
    'nav.openPdf': '打开 PDF',
    'nav.settings': '打开设置',
    'reader.autoCrop': '自动裁边',
    'reader.fullBleed': '原始页幅',
    'reader.outline': '大纲',
    'reader.outlineEmpty': '此文档暂无目录书签。',
    'reader.notes': '笔记',
    'reader.notesEmpty': '暂无笔记或摘录。',
    'reader.pageJumpHint': '输入页码后按回车跳转',
    'reader.boxToMd': '框选→MD (X)',
    'reader.tabFormula': '公式 (LaTeX)',
    'reader.tabTable': '表格 (Markdown)',
    'reader.tabQuote': '原文摘录',
    'reader.extractEmpty': '该区域未识别到文字。',
    'reader.quickJump': '快速跳转',
    'reader.demoBadge': '示例模式',
    'common.open': '打开',
    'reader.pinned': '已钉住',
    'reader.jump': '跳转',
    'reader.unpin': '取消钉住',
    'reader.extract': '提取',
    'reader.copyMarkdown': '复制 Markdown (⌘C)',
    'reader.pinRegion': '钉住区域',
    'reader.saveToNotes': '保存到笔记',
    'reader.copyPng': '复制 PNG',
    'radar.placeholder': '搜索 PDF、公式与笔记（中英文）…',
    'radar.all': '全部',
    'radar.notesOnly': '仅笔记',
    'radar.empty': '未找到匹配结果。',
    'radar.shortcuts': '↵ 跳转 · ⇧↵ 复制深链 · Tab 仅笔记 · Esc 关闭',
    'vault.allFolders': '全部目录',
    'vault.watchFolder': '+ 监视文件夹',
    'vault.emptyTitle': '尚未索引任何 PDF',
    'vault.emptyBody': '添加监视文件夹（支持只读 Zotero/storage），以 BLAKE3 计算哈希并建立本地 Tantivy 全文索引。',
    'vault.colTitle': '标题与作者',
    'vault.colYear': '年份',
    'vault.colPages': '页数',
    'vault.colNotes': '笔记',
    'vault.colHash': '哈希',
    'vault.colRoute': '路由 / 索引',
    'vault.openInReader': '在阅读器中打开',
    'vault.obsidianPreview': 'OBSIDIAN MARKDOWN 预览',
    'vault.copyMd': '复制 .md',
    'settings.title': '设置与模型包',
    'settings.language': '界面语言',
    'settings.appearance': '外观主题',
    'settings.desktop': '桌面集成',
    'settings.createShortcut': '创建桌面快捷方式',
    'settings.obsidianDir': 'Obsidian 导出目录',
    'settings.byokTitle': 'BYOK 视觉 API（第 1 层 · 可选）',
    'settings.apiKeyPlaceholder': 'API 密钥（仅保存在本地）',
    'settings.shortcutCreated': '已创建桌面快捷方式',
    'settings.shortcutFailed': '创建桌面快捷方式失败',
    'settings.modelPacksTitle': '可选模型包（APACHE-2.0 / MIT）',
    'settings.download': '下载',
    'settings.installed': '已安装',
    'update.title': '发现新版本',
    'update.sectionTitle': '软件更新',
    'update.currentVersion': '当前版本',
    'update.autoCheck': '启动时自动检查更新',
    'update.endpointLabel': '更新源地址',
    'update.endpointHint': '支持 Forgejo/GitHub Releases API、Tauri latest.json 或本地 file:// 清单。',
    'update.resetEndpoint': '恢复默认',
    'update.checkNow': '检查更新',
    'update.checking': '正在检查…',
    'update.upToDate': '已是最新版本',
    'update.available': '发现新版本',
    'update.installNow': '立即更新',
    'update.installing': '正在下载并启动安装…',
    'update.remindLater': '稍后提醒',
    'update.skipVersion': '跳过此版本',
    'update.noNotes': '此版本未提供更新说明。',
    'update.checkFailed': '检查更新失败',
    'update.launched': '已启动安装程序',
    'update.manualHint': '也可在终端执行以下命令安装：',
    'update.copyCmd': '复制命令',
  },
  'zh-en': {
    'nav.reader': '阅读 Reader',
    'nav.vault': '库 Vault',
    'nav.search': '⌘K 搜索 Search',
    'nav.openPdf': '打开 Open PDF',
    'nav.settings': '设置 Settings',
    'reader.autoCrop': '裁边 Auto-crop',
    'reader.fullBleed': '原幅 Full Bleed',
    'reader.outline': '大纲 Outline',
    'reader.outlineEmpty': '暂无目录 / No outline bookmarks.',
    'reader.notes': '笔记 Notes',
    'reader.notesEmpty': '暂无笔记 / No notes yet.',
    'reader.pageJumpHint': '跳转页码 / Jump to page',
    'reader.boxToMd': '框选→MD (X)',
    'reader.tabFormula': '公式 LaTeX',
    'reader.tabTable': '表格 Table',
    'reader.tabQuote': '摘录 Quote',
    'reader.extractEmpty': '未识别到文字 / No text detected.',
    'reader.quickJump': '快速跳转 / Quick jump',
    'reader.demoBadge': '示例 Demo',
    'common.open': '打开 Open',
    'reader.pinned': '已钉住 PINNED',
    'reader.jump': '跳转 Jump',
    'reader.unpin': '取消 Unpin',
    'reader.extract': '提取 EXTRACT',
    'reader.copyMarkdown': '复制 Copy Markdown (⌘C)',
    'reader.pinRegion': '钉住 Pin Region',
    'reader.saveToNotes': '保存 Save to Notes',
    'reader.copyPng': '复制 Copy PNG',
    'radar.placeholder': '搜索 PDF、公式与笔记 / Search PDFs, formulas, notes…',
    'radar.all': '全部 All',
    'radar.notesOnly': '仅笔记 Notes',
    'radar.empty': '未找到匹配 / No matches found.',
    'radar.shortcuts': '↵ 跳转 Jump · ⇧↵ 复制深链 Copy link · Tab 仅笔记 Notes · Esc 关闭 Close',
    'vault.allFolders': '全部目录 All folders',
    'vault.watchFolder': '+ 监视 Watch Folder',
    'vault.emptyTitle': '尚未索引任何 PDF / No PDFs indexed yet',
    'vault.emptyBody': '添加监视文件夹（支持只读 Zotero/storage），使用 BLAKE3 哈希并构建 Tantivy 索引。',
    'vault.colTitle': '标题与作者 / TITLE & AUTHORS',
    'vault.colYear': '年份 YEAR',
    'vault.colPages': '页数 PAGES',
    'vault.colNotes': '笔记 NOTES',
    'vault.colHash': '哈希 HASH',
    'vault.colRoute': '路由 / ROUTE',
    'vault.openInReader': '打开 Open in Reader',
    'vault.obsidianPreview': 'OBSIDIAN MARKDOWN 预览 / PREVIEW',
    'vault.copyMd': '复制 Copy .md',
    'settings.title': '设置与模型包 / SETTINGS & MODEL PACKS',
    'settings.language': '界面语言 / LANGUAGE',
    'settings.appearance': '外观主题 / APPEARANCE',
    'settings.desktop': '桌面集成 / DESKTOP INTEGRATION',
    'settings.createShortcut': '创建桌面快捷方式 / Create Desktop Shortcut',
    'settings.obsidianDir': 'Obsidian 导出目录 / OBSIDIAN EXPORT FOLDER',
    'settings.byokTitle': 'BYOK 视觉 API / BYOK VISION API (TIER 1)',
    'settings.apiKeyPlaceholder': 'API 密钥（仅本地）/ API key (stored locally only)',
    'settings.shortcutCreated': '已创建快捷方式 / Shortcut created',
    'settings.shortcutFailed': '创建失败 / Failed to create shortcut',
    'settings.modelPacksTitle': '可选模型包 / OPTIONAL MODEL PACKS (APACHE-2.0 / MIT)',
    'settings.download': '下载 Download',
    'settings.installed': '已安装 Installed',
    'update.title': '发现新版本 / UPDATE AVAILABLE',
    'update.sectionTitle': '软件更新 / SOFTWARE UPDATES',
    'update.currentVersion': '当前版本 / Current',
    'update.autoCheck': '启动时自动检查 / Auto-check on startup',
    'update.endpointLabel': '更新源 / Endpoint',
    'update.endpointHint': '支持 Forgejo/GitHub API、latest.json 或 file://。',
    'update.resetEndpoint': '恢复默认 Reset',
    'update.checkNow': '检查更新 / Check Now',
    'update.checking': '检查中 / Checking…',
    'update.upToDate': '已是最新 / Up to date',
    'update.available': '有更新 / Update available',
    'update.installNow': '立即更新 / Install Now',
    'update.installing': '安装中 / Installing…',
    'update.remindLater': '稍后提醒 / Later',
    'update.skipVersion': '跳过此版本 / Skip',
    'update.noNotes': '暂无说明 / No release notes.',
    'update.checkFailed': '检查失败 / Update check failed',
    'update.launched': '已启动安装 / Installer launched',
    'update.manualHint': '手动安装命令 / Manual command:',
    'update.copyCmd': '复制 Copy',
  },
  en: {
    'nav.reader': 'Reader',
    'nav.vault': 'Vault',
    'nav.search': '⌘K Search',
    'nav.openPdf': 'Open PDF',
    'nav.settings': 'Open Settings',
    'reader.autoCrop': 'Auto-crop',
    'reader.fullBleed': 'Full Bleed',
    'reader.outline': 'Outline',
    'reader.outlineEmpty': 'No outline bookmarks in this document.',
    'reader.notes': 'Notes',
    'reader.notesEmpty': 'No notes or extracts yet.',
    'reader.pageJumpHint': 'Type a page number and press Enter',
    'reader.boxToMd': 'Box → MD (X)',
    'reader.tabFormula': 'Formula (LaTeX)',
    'reader.tabTable': 'Table (MD)',
    'reader.tabQuote': 'Quote',
    'reader.extractEmpty': 'No text detected in this region.',
    'reader.quickJump': 'Quick jump',
    'reader.demoBadge': 'Demo',
    'common.open': 'Open',
    'reader.pinned': 'PINNED',
    'reader.jump': 'Jump',
    'reader.unpin': 'Unpin',
    'reader.extract': 'EXTRACT',
    'reader.copyMarkdown': 'Copy Markdown (⌘C)',
    'reader.pinRegion': 'Pin Region',
    'reader.saveToNotes': 'Save to Notes',
    'reader.copyPng': 'Copy PNG',
    'radar.placeholder': 'Search PDFs, formulas, notes (EN + 中文)...',
    'radar.all': 'All',
    'radar.notesOnly': 'Notes only',
    'radar.empty': 'No matches found.',
    'radar.shortcuts': '↵ Jump · ⇧↵ Copy deep link · Tab Notes only · Esc Close',
    'vault.allFolders': 'All folders',
    'vault.watchFolder': '+ Watch Folder',
    'vault.emptyTitle': 'No PDFs indexed yet',
    'vault.emptyBody':
      'Add a watched folder (including read-only Zotero/storage) to hash documents with BLAKE3 and build the local Tantivy full-text index.',
    'vault.colTitle': 'TITLE & AUTHORS',
    'vault.colYear': 'YEAR',
    'vault.colPages': 'PAGES',
    'vault.colNotes': 'NOTES',
    'vault.colHash': 'HASH',
    'vault.colRoute': 'ROUTE / INDEX',
    'vault.openInReader': 'Open in Reader',
    'vault.obsidianPreview': 'OBSIDIAN MARKDOWN PREVIEW',
    'vault.copyMd': 'Copy .md',
    'settings.title': 'SETTINGS & MODEL PACKS',
    'settings.language': 'LANGUAGE',
    'settings.appearance': 'APPEARANCE',
    'settings.desktop': 'DESKTOP INTEGRATION',
    'settings.createShortcut': 'Create Desktop Shortcut',
    'settings.obsidianDir': 'OBSIDIAN EXPORT FOLDER',
    'settings.byokTitle': 'BYOK VISION API (TIER 1 · OPTIONAL)',
    'settings.apiKeyPlaceholder': 'API key (stored locally only)',
    'settings.shortcutCreated': 'Desktop shortcut created',
    'settings.shortcutFailed': 'Failed to create desktop shortcut',
    'settings.modelPacksTitle': 'OPTIONAL MODEL PACKS (APACHE-2.0 / MIT)',
    'settings.download': 'Download',
    'settings.installed': 'Installed',
    'update.title': 'UPDATE AVAILABLE',
    'update.sectionTitle': 'SOFTWARE UPDATES',
    'update.currentVersion': 'Current version',
    'update.autoCheck': 'Auto-check on startup',
    'update.endpointLabel': 'Update endpoint',
    'update.endpointHint': 'Supports Forgejo/GitHub Releases API, Tauri latest.json, or local file:// manifest.',
    'update.resetEndpoint': 'Reset',
    'update.checkNow': 'Check for Updates',
    'update.checking': 'Checking…',
    'update.upToDate': 'Up to date',
    'update.available': 'Update available',
    'update.installNow': 'Install Now',
    'update.installing': 'Downloading & launching…',
    'update.remindLater': 'Remind Later',
    'update.skipVersion': 'Skip This Version',
    'update.noNotes': 'No release notes provided.',
    'update.checkFailed': 'Update check failed',
    'update.launched': 'Installer launched',
    'update.manualHint': 'Or run manually in terminal:',
    'update.copyCmd': 'Copy command',
  },
};

export function translate(locale: LanguageMode, key: MessageKey): string {
  return MESSAGES[locale][key];
}

export function formatEngineLabel(label: string, locale: LanguageMode): string {
  if (locale === 'en') return label;
  const lower = label.toLowerCase();
  if (lower === 'native' || lower.includes('xy-cut')) {
    return locale === 'zh-CN' ? '原生文字提取' : '原生 Native';
  }
  return label;
}

export function formatThemeLabel(theme: 'light' | 'dark' | 'optical', locale: LanguageMode): string {
  if (locale === 'zh-CN') {
    if (theme === 'light') return '浅色（安第斯阴天）';
    if (theme === 'dark') return '深色（雨幕黄昏）';
    return '护眼光学着色';
  }
  if (locale === 'zh-en') {
    if (theme === 'light') return '浅色 Light (Andean Overcast)';
    if (theme === 'dark') return '深色 Dark (Rain Dusk)';
    return '护眼 Optical Tint';
  }
  if (theme === 'light') return 'Light (Andean Overcast)';
  if (theme === 'dark') return 'Dark (Rain Dusk)';
  return 'Optical Tint';
}

export function formatRadarTelemetry(
  elapsedMs: number,
  totalHits: number,
  totalDocs: number,
  locale: LanguageMode
): string {
  if (locale === 'zh-CN') {
    return `${elapsedMs} ms · ${totalHits.toLocaleString()} 条命中 / ${totalDocs.toLocaleString()} 篇文档`;
  }
  if (locale === 'zh-en') {
    return `${elapsedMs} ms · ${totalHits.toLocaleString()} 命中 hits / ${totalDocs.toLocaleString()} docs`;
  }
  return `${elapsedMs} ms · ${totalHits.toLocaleString()} hits / ${totalDocs.toLocaleString()} docs`;
}

export function formatRouteSummary(badCmapPages: number, locale: LanguageMode): string {
  if (badCmapPages > 0) {
    if (locale === 'zh-CN') return `${badCmapPages}页 CMap 异常 → 视觉`;
    if (locale === 'zh-en') return `${badCmapPages}p Bad CMap → 视觉 Visual`;
    return `${badCmapPages}p Bad CMap → Visual`;
  }
  if (locale === 'zh-CN') return '原生干净文本';
  if (locale === 'zh-en') return '原生 Clean Native';
  return 'Clean Native';
}

const MODEL_PACK_ROLES: Record<string, { zh: string; zhen: string }> = {
  'rt-doclayout': {
    zh: '版面与阅读顺序检测',
    zhen: '版面检测 / Layout & reading-order detection',
  },
  'rt-doclayout-v3': {
    zh: '版面与阅读顺序检测',
    zhen: '版面检测 / Layout & reading-order detection',
  },
  'paddleocr-vl-1.8': {
    zh: '高密公式、表格与中文 OCR',
    zhen: '公式表格与中文 / Dense formula, table & CJK OCR',
  },
  'glm-ocr': {
    zh: '多语言文档视觉 OCR',
    zhen: '多语言视觉 / Multilingual document vision OCR',
  },
  'glm-ocr-0.9b': {
    zh: '多语言文档视觉 OCR',
    zhen: '多语言视觉 / Multilingual document vision OCR',
  },
  'lightonocr-2': {
    zh: '端到端整页转 Markdown',
    zhen: '整页转 MD / End-to-end page-to-Markdown',
  },
  'lighton-ocr-2': {
    zh: '端到端整页转 Markdown',
    zhen: '整页转 MD / End-to-end page-to-Markdown',
  },
  texo: {
    zh: '快速框选公式转 LaTeX',
    zhen: '公式转 LaTeX / Fast cropped equation → LaTeX',
  },
  'texo-20m': {
    zh: '快速框选公式转 LaTeX',
    zhen: '公式转 LaTeX / Fast cropped equation → LaTeX',
  },
};

export function formatUpdateError(rawError: string, locale: LanguageMode): string {
  const lower = rawError.toLowerCase();
  if (lower.includes('403') || lower.includes('401')) {
    if (locale === 'zh-CN') return '更新源返回 403/401：私有仓库需要鉴权，请改用公开地址或本地 file:// 清单。';
    if (locale === 'zh-en') return '更新源鉴权失败 (403/401) / Private repo requires auth or use local file:// manifest.';
    return 'Update endpoint returned 403/401 (private repo requires auth, or use a local file:// manifest).';
  }
  if (lower.includes('404')) {
    if (locale === 'zh-CN') return '更新源暂无已发布版本 (404)。';
    if (locale === 'zh-en') return '暂无发布版本 / No published release found (404).';
    return 'No published release found at endpoint (404).';
  }
  return rawError;
}

export function formatModelPackRole(
  packId: string,
  fallbackRole: string,
  locale: LanguageMode
): string {
  const entry = MODEL_PACK_ROLES[packId];
  if (!entry) return fallbackRole;
  if (locale === 'zh-CN') return entry.zh;
  if (locale === 'zh-en') return entry.zhen;
  return fallbackRole;
}

interface I18nContextValue {
  locale: LanguageMode;
  t: (key: MessageKey) => string;
  onChangeLocale?: (next: LanguageMode) => void;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  t: (key) => MESSAGES.en[key],
});

export const I18nProvider: React.FC<{
  locale: LanguageMode;
  onChangeLocale?: (next: LanguageMode) => void;
  children: React.ReactNode;
}> = ({ locale, onChangeLocale, children }) => {
  useEffect(() => {
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN';
  }, [locale]);

  const value: I18nContextValue = {
    locale,
    t: (key) => translate(locale, key),
    onChangeLocale,
  };

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
