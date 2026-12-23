'use client';

import { useTranslations } from 'next-intl';
import { Modal } from '@/components/ui/modal';
import { useUi } from '@/stores/ui';

/** Klaviatura yorliqlari (pleyer kontrolleri bilan bir xil ro'yxat — `player-controller.tsx`). */
export const SHORTCUTS = [
  ['playPause', ['Space']],
  ['seek', ['←', '→']],
  ['track', ['Shift', '← →']],
  ['volume', ['↑', '↓']],
  ['mute', ['M']],
  ['like', ['L']],
  ['search', ['/']],
  ['palette', ['Ctrl / ⌘', 'K']],
  ['help', ['?']],
] as const;

export type ShortcutId = (typeof SHORTCUTS)[number][0];

export function ShortcutList() {
  const t = useTranslations('settings.sc');
  return (
    <dl className="divide-y divide-white/[0.06]">
      {SHORTCUTS.map(([id, keys]) => (
        <div key={id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
          <dt className="text-fg-2">{t(id)}</dt>
          <dd className="flex shrink-0 items-center gap-1">
            {keys.map((k) => (
              <kbd
                key={k}
                className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-1 font-sans text-xs font-semibold"
              >
                {k}
              </kbd>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** `?` bilan ochiladigan yordam oynasi. */
export function ShortcutsDialog() {
  const t = useTranslations('settings');
  const open = useUi((s) => s.shortcutsOpen);
  const setOpen = useUi((s) => s.setShortcuts);
  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={t('shortcuts')}
      description={t('shortcutsHint')}
      className="sm:max-w-lg"
    >
      <div className="mt-4">
        <ShortcutList />
      </div>
    </Modal>
  );
}
