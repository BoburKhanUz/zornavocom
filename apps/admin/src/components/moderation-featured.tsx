'use client';
import { BadgeCheck } from 'lucide-react';
import { Badge } from '@zornavo/panel-ui';
import type { AdminModerationItem } from '@zornavo/shared';
import { useT } from '@/lib/i18n';

/** Moderatsiya: qaysi qoʻshiqda kim ishtirokchi. Yuboruvchi boshqarmaydigan sanʼatkor alohida belgilanadi. */
export function ModerationFeatured({ item }: { item: object }) {
  const { t } = useT();
  const all = (item as Partial<AdminModerationItem>).tracks ?? [];
  const tracks = all.filter((x) => x.featuredArtists?.length);
  if (!tracks.length) return null;
  const foreign = tracks.some((x) => x.featuredArtists!.some((a) => !a.managed));
  return (
    <section
      className="rounded-lg border border-line-strong px-4 py-3 text-sm"
      data-testid="moderation-featured"
    >
      <h3 className="font-medium text-fg">{t('xArtist.modFeatured')}</h3>
      <ul className="mt-2 flex flex-col gap-2">
        {tracks.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {all.length > 1 && <span className="break-words text-fg-muted">{x.title}:</span>}
            {x.featuredArtists!.map((a) => (
              <span key={a.id} className="flex flex-wrap items-center gap-1.5 text-fg">
                <span className="break-words">{a.name}</span>
                {a.verified && (
                  <BadgeCheck
                    className="size-4 shrink-0 text-accent"
                    aria-label={t('catalog.verified')}
                  />
                )}
                {!a.managed && <Badge tone="warning">{t('xArtist.modFeaturedOther')}</Badge>}
              </span>
            ))}
          </li>
        ))}
      </ul>
      {foreign && <p className="mt-2 text-fg-subtle">{t('xArtist.modFeaturedHint')}</p>}
    </section>
  );
}
