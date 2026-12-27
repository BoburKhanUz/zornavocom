'use client';

import { Share2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import type { ShareTarget } from '@/lib/share-url';
import { shareTarget } from './share';

export function ShareButton({
  target,
  shareToken,
  size = 'lg',
}: {
  target: ShareTarget;
  shareToken?: string | null;
  size?: 'md' | 'lg';
}) {
  const t = useTranslations('social');
  return (
    <IconButton
      label={t('share')}
      size={size}
      onClick={() =>
        void shareTarget(
          target,
          { copied: t('linkCopied'), failed: t('shareFailed') },
          { shareToken },
        )
      }
    >
      <Share2 className="size-5" aria-hidden />
    </IconButton>
  );
}

/** Kutubxonaga saqlash / obuna tugmasi (holatga qarab matn). */
export function ToggleChip({
  active,
  onClick,
  activeLabel,
  label,
  busy,
}: {
  active: boolean;
  onClick(): void;
  activeLabel: string;
  label: string;
  busy?: boolean;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-pressed={active}
      disabled={busy}
      onClick={onClick}
      className={active ? 'border-accent/50 text-accent' : undefined}
    >
      {active ? activeLabel : label}
    </Button>
  );
}
