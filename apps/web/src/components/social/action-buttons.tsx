'use client';

import { Radio, Share2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import type { ShareTarget } from '@/lib/share-url';
import { isAuthed } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { startRadio } from './radio';
import { shareTarget } from './share';

/** Trek yoki artist asosida radio (cheksiz navbat). Mehmon — kirish oynasi. */
export async function startRadioWithToast(
  seedType: 'track' | 'artist',
  seedId: string,
  t: (key: 'radioFailed') => string,
): Promise<void> {
  if (!isAuthed()) {
    useUi.getState().openLogin('generic');
    return;
  }
  try {
    await startRadio(seedType, seedId);
  } catch {
    toast({ message: t('radioFailed'), tone: 'error' });
  }
}

export function RadioButton({ seedType, seedId, size = 'lg' }: { seedType: 'track' | 'artist'; seedId: string; size?: 'md' | 'lg' }) {
  const t = useTranslations('social');
  const [busy, setBusy] = useState(false);
  return (
    <IconButton
      label={t('startRadio')}
      size={size}
      aria-busy={busy || undefined}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await startRadioWithToast(seedType, seedId, t);
        setBusy(false);
      }}
    >
      <Radio className="size-6" aria-hidden />
    </IconButton>
  );
}

export function ShareButton({ target, shareToken, size = 'lg' }: { target: ShareTarget; shareToken?: string | null; size?: 'md' | 'lg' }) {
  const t = useTranslations('social');
  return (
    <IconButton
      label={t('share')}
      size={size}
      onClick={() => void shareTarget(target, { copied: t('linkCopied'), failed: t('shareFailed') }, { shareToken })}
    >
      <Share2 className="size-5" aria-hidden />
    </IconButton>
  );
}

/** Kutubxonaga saqlash / obuna tugmasi (holatga qarab matn). */
export function ToggleChip({ active, onClick, activeLabel, label, busy }: { active: boolean; onClick(): void; activeLabel: string; label: string; busy?: boolean }) {
  return (
    <Button variant="outline" size="sm" aria-pressed={active} disabled={busy} onClick={onClick} className={active ? 'border-accent/50 text-accent' : undefined}>
      {active ? activeLabel : label}
    </Button>
  );
}
