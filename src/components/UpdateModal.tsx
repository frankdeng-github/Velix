import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Copy, Download, X } from 'lucide-react';
import { toast } from 'sonner';
import { useI18n } from '../lib/i18n';
import type { UpdateCheckResult } from '../types/velix';

interface UpdateModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  updateInfo: UpdateCheckResult | null;
  installing?: boolean;
  fallbackCommand?: string | null;
  onInstallNow: () => void;
  onSkipVersion: (version: string) => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  onOpenChange,
  updateInfo,
  installing = false,
  fallbackCommand = null,
  onInstallNow,
  onSkipVersion,
}) => {
  const { t } = useI18n();
  if (!updateInfo) return null;

  const latest = updateInfo.latest_version ?? '';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="velix-dialog-overlay fixed inset-0 z-50"
          style={{ backgroundColor: 'var(--overlay-backdrop)' }}
        />
        <Dialog.Content
          data-testid="update-modal"
          className="velix-dialog-content fixed left-1/2 top-1/2 z-50 w-[min(480px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 p-0"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-grout)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            className="flex items-center justify-between px-4 py-3"
            style={{ borderBottom: '1px solid var(--border-grout)' }}
          >
            <Dialog.Title className="font-display text-sm font-bold tracking-wide">
              {t('update.title')}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="velix-btn cursor-pointer p-1" aria-label="Close">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <div className="space-y-4 p-4 text-xs">
            <div className="font-mono text-sm font-semibold tabular-nums">
              v{updateInfo.current_version} →{' '}
              <span style={{ color: 'var(--accent-primary)' }}>v{latest}</span>
            </div>

            <pre
              className="m-0 max-h-40 overflow-auto whitespace-pre-wrap p-3 font-sans text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                border: '1px solid var(--border-grout)',
                color: 'var(--text-primary)',
              }}
            >
              {updateInfo.release_notes?.trim() || t('update.noNotes')}
            </pre>

            {fallbackCommand && (
              <div className="space-y-1">
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {t('update.manualHint')}
                </div>
                <div
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 font-mono text-[10px]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    border: '1px solid var(--border-grout)',
                  }}
                >
                  <code className="truncate">{fallbackCommand}</code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(fallbackCommand).catch(() => {});
                      toast.success(t('update.copyCmd'));
                    }}
                    className="velix-btn shrink-0 cursor-pointer p-1"
                    aria-label={t('update.copyCmd')}
                  >
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={installing}
                  onClick={onInstallNow}
                  className="velix-btn flex cursor-pointer items-center gap-1.5 px-3 py-1.5 font-medium disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-primary-fg)',
                  }}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {installing ? t('update.installing') : t('update.installNow')}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="velix-btn cursor-pointer px-3 py-1.5"
                  style={{
                    border: '1px solid var(--border-grout)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {t('update.remindLater')}
                </button>
              </div>
              {latest && (
                <button
                  type="button"
                  onClick={() => onSkipVersion(latest)}
                  className="cursor-pointer text-[11px] underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {t('update.skipVersion')}
                </button>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
