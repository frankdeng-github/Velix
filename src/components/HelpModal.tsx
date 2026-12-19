import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface HelpModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ open, onOpenChange }) => {
  const { locale } = useI18n();

  const title =
    locale === 'en' ? 'QUICK START & SHORTCUTS' : locale === 'zh-en' ? '使用帮助 / HELP' : '使用帮助与快捷键';

  const shortcuts: [string, string][] =
    locale === 'en'
      ? [
          ['Ctrl+K / ⌘K', 'Open instant global search'],
          ['X', 'Toggle box-select to Markdown'],
          ['← / → / PgUp / PgDn', 'Previous / next page'],
          ['+ / - / 0', 'Zoom in / out / reset'],
          ['?', 'Open this help dialog'],
          ['Esc', 'Close active overlay'],
        ]
      : locale === 'zh-en'
        ? [
            ['Ctrl+K / ⌘K', '全局搜索 / Instant global search'],
            ['X', '框选转 MD / Toggle box-select to Markdown'],
            ['← / → / PgUp / PgDn', '翻页 / Previous / next page'],
            ['+ / - / 0', '缩放 / Zoom in / out / reset'],
            ['?', '帮助 / Open help dialog'],
            ['Esc', '关闭 / Close active overlay'],
          ]
        : [
            ['Ctrl+K / ⌘K', '打开毫秒级全局搜索'],
            ['X', '开关框选提取为 Markdown'],
            ['← / → / PgUp / PgDn', '上一页 / 下一页'],
            ['+ / - / 0', '放大 / 缩小 / 重置缩放'],
            ['?', '打开本帮助窗口'],
            ['Esc', '关闭当前弹层'],
          ];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="velix-dialog-overlay fixed inset-0 z-50"
          style={{ backgroundColor: 'var(--overlay-backdrop)' }}
        />
        <Dialog.Content
          className="velix-dialog-content fixed left-1/2 top-1/2 z-50 w-[min(460px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 p-0"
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
              {title}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                className="velix-btn cursor-pointer p-1"
                aria-label="Close help"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          <div className="divide-y p-2 text-xs" style={{ borderColor: 'var(--border-grout)' }}>
            {shortcuts.map(([key, desc]) => (
              <div
                key={key}
                className="flex items-center justify-between px-3 py-2"
                style={{ borderBottom: '1px solid var(--border-grout)' }}
              >
                <kbd
                  className="font-mono px-1.5 py-0.5 text-[11px]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    border: '1px solid var(--border-grout)',
                  }}
                >
                  {key}
                </kbd>
                <span style={{ color: 'var(--text-secondary)' }}>{desc}</span>
              </div>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
