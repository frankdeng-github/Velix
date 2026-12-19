import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { createDesktopShortcut } from '../lib/tauriBridge';
import { formatModelPackRole, formatThemeLabel, useI18n } from '../lib/i18n';
import type { LanguageMode, ModelPack, ThemeMode, VelixSettings } from '../types/velix';

interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: VelixSettings;
  modelPacks: ModelPack[];
  onUpdateSettings: (next: VelixSettings) => void;
  onDownloadPack: (packId: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onOpenChange,
  settings,
  modelPacks,
  onUpdateSettings,
  onDownloadPack,
}) => {
  const { locale, t } = useI18n();
  const languageOptions: { value: LanguageMode; label: string }[] = [
    { value: 'zh-CN', label: '简体中文' },
    { value: 'zh-en', label: '中英双语' },
    { value: 'en', label: 'English' },
  ];
  const themeOptions: { value: ThemeMode; label: string }[] = [
    { value: 'light', label: formatThemeLabel('light', locale) },
    { value: 'dark', label: formatThemeLabel('dark', locale) },
    { value: 'optical', label: formatThemeLabel('optical', locale) },
  ];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="velix-dialog-overlay fixed inset-0 z-50"
          style={{ backgroundColor: 'var(--overlay-backdrop)' }}
        />
        <Dialog.Content
          className="velix-dialog-content fixed left-1/2 top-1/2 z-50 max-h-[85dvh] w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto p-0"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-grout)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            className="flex items-center justify-between px-5 py-3"
            style={{ borderBottom: '1px solid var(--border-grout)' }}
          >
            <Dialog.Title className="font-display text-base font-bold tracking-wide">
              {t('settings.title')}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                className="velix-btn cursor-pointer p-1"
                aria-label="Close settings"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <div className="space-y-5 p-5 text-xs">
            {/* Language */}
            <section>
              <h3
                className="font-display mb-2 text-xs font-semibold tracking-wider"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t('settings.language')}
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {languageOptions.map((opt) => {
                  const active = settings.language === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, language: opt.value })}
                      className="velix-btn cursor-pointer px-3 py-2 text-left text-xs font-medium"
                      style={{
                        border: active
                          ? '1px solid var(--accent-primary)'
                          : '1px solid var(--border-grout)',
                        backgroundColor: active
                          ? 'var(--accent-primary)'
                          : 'var(--bg-canvas)',
                        color: active ? 'var(--accent-primary-fg)' : 'var(--text-primary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Theme */}
            <section>
              <h3
                className="font-display mb-2 text-xs font-semibold tracking-wider"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t('settings.appearance')}
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {themeOptions.map((opt) => {
                  const active = settings.theme === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, theme: opt.value })}
                      className="velix-btn cursor-pointer px-3 py-2 text-left text-xs font-medium"
                      style={{
                        border: active
                          ? '1px solid var(--accent-primary)'
                          : '1px solid var(--border-grout)',
                        backgroundColor: active
                          ? 'var(--accent-primary)'
                          : 'var(--bg-canvas)',
                        color: active ? 'var(--accent-primary-fg)' : 'var(--text-primary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Desktop Shortcut */}
            <section>
              <h3
                className="font-display mb-2 text-xs font-semibold tracking-wider"
                style={{ color: 'var(--text-secondary)' }}
              >
                DESKTOP INTEGRATION
              </h3>
              <button
                type="button"
                onClick={() => {
                  createDesktopShortcut()
                    .then((dest) => toast.success(`Created shortcut at ${dest}`))
                    .catch(() => toast.error('Failed to create desktop shortcut'));
                }}
                className="velix-btn cursor-pointer px-3 py-1.5 text-xs font-medium"
                style={{
                  border: '1px solid var(--border-grout)',
                  backgroundColor: 'var(--bg-canvas)',
                  color: 'var(--text-primary)',
                }}
              >
                Create Desktop Shortcut
              </button>
            </section>

            {/* Obsidian Export Dir */}
            <section>
              <h3
                className="font-display mb-2 text-xs font-semibold tracking-wider"
                style={{ color: 'var(--text-secondary)' }}
              >
                OBSIDIAN EXPORT FOLDER
              </h3>
              <input
                type="text"
                value={settings.obsidian_export_dir}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, obsidian_export_dir: e.target.value })
                }
                className="w-full px-3 py-2 font-mono text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  border: '1px solid var(--border-grout)',
                  color: 'var(--text-primary)',
                }}
              />
            </section>

            {/* BYOK Vision API */}
            <section className="space-y-2">
              <h3
                className="font-display m-0 text-xs font-semibold tracking-wider"
                style={{ color: 'var(--text-secondary)' }}
              >
                BYOK VISION API (TIER 1 · OPTIONAL)
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={settings.byok_endpoint}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, byok_endpoint: e.target.value })
                  }
                  placeholder="https://api.openai.com/v1"
                  className="px-3 py-2 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    border: '1px solid var(--border-grout)',
                    color: 'var(--text-primary)',
                  }}
                />
                <input
                  type="text"
                  value={settings.byok_model}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, byok_model: e.target.value })
                  }
                  placeholder="gpt-4o-mini"
                  className="px-3 py-2 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    border: '1px solid var(--border-grout)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <input
                type="password"
                value={settings.byok_api_key}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, byok_api_key: e.target.value })
                }
                placeholder="API key (stored locally only)"
                className="w-full px-3 py-2 font-mono text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  border: '1px solid var(--border-grout)',
                  color: 'var(--text-primary)',
                }}
              />
            </section>

            {/* Apache-2.0 / MIT Local Model Packs */}
            <section>
              <h3
                className="font-display mb-2 text-xs font-semibold tracking-wider"
                style={{ color: 'var(--text-secondary)' }}
              >
                OPTIONAL MODEL PACKS (APACHE-2.0 / MIT)
              </h3>
              <div style={{ border: '1px solid var(--border-grout)' }}>
                {modelPacks.map((pack, idx) => (
                  <div
                    key={pack.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    style={{
                      borderBottom:
                        idx < modelPacks.length - 1 ? '1px solid var(--border-grout)' : 'none',
                    }}
                  >
                    <div>
                      <div className="font-medium">
                        {pack.name}{' '}
                        <span
                          className="font-mono text-[10px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          ({pack.size_label} · {pack.license})
                        </span>
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {formatModelPackRole(pack.id, pack.role, locale)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={pack.installed}
                      onClick={() => onDownloadPack(pack.id)}
                      className="velix-btn cursor-pointer px-2.5 py-1 text-[11px] font-medium disabled:cursor-default disabled:opacity-70"
                      style={{
                        backgroundColor: pack.installed
                          ? 'var(--accent-verified-bg)'
                          : 'transparent',
                        color: pack.installed
                          ? 'var(--accent-verified)'
                          : 'var(--text-primary)',
                        border: '1px solid var(--border-grout)',
                      }}
                    >
                      {pack.installed ? t('settings.installed') : t('settings.download')}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
