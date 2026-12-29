'use client';
import { X } from 'lucide-react';
import { Badge, Input } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { gapsApi } from '@/lib/api-ext/gaps';
import { ROSTER_MAX, equalShares, sharesOk, totalPercent, type Roster } from '@/lib/roster';
import { EntityPicker } from './entity-picker';
import { FormError } from './release-form';
import { useSession } from './session';

/**
 * Sanʼatkorlar: bir nechtasi tanlanadi, birinchisi asosiy. Ikki va undan koʻp boʻlsa har birining daromad foizi
 * yoziladi. Tarkib oʻzgarsa foizlar teng boʻlinadi.
 */
export function RosterField({
  value,
  onChange,
  fixedMain,
  hint,
}: {
  value: Roster;
  onChange: (r: Roster) => void;
  /** Saqlangan relizda asosiy sanʼatkor almashmaydi. */
  fixedMain?: boolean;
  hint?: string;
}) {
  const { t } = useT();
  const { can } = useSession();
  const list = value.artists;
  const set = (artists: { id: string; name: string }[]) =>
    onChange({ ...value, artists: equalShares(artists) });
  const several = list.length > 1;
  const money = several && !value.locked && can('royalty.approve');
  const total = totalPercent(value);
  return (
    <div className="flex flex-col gap-2">
      {list.length > 0 && (
        <ul className="flex flex-col gap-2">
          {list.map((a, i) => (
            <li
              key={a.id}
              className="flex min-h-12 items-center gap-2 rounded-lg border border-line-strong bg-bg py-1 pl-3 pr-1 text-sm text-fg"
            >
              <span className="min-w-0 flex-1 truncate">{a.name}</span>
              {several && i === 0 && <Badge>{t('xArtist.mainArtist')}</Badge>}
              {money && (
                <label className="flex shrink-0 items-center gap-1.5 text-fg-muted">
                  <Input
                    className="w-20 text-right tabular-nums"
                    inputMode="decimal"
                    maxLength={6}
                    aria-label={t('xArtist.shareOf', { name: a.name })}
                    value={a.percent}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        artists: list.map((x) =>
                          x.id === a.id ? { ...x, percent: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  %
                </label>
              )}
              {fixedMain && i === 0 ? (
                <span className={money ? 'w-11 shrink-0' : 'w-2 shrink-0'} />
              ) : (
                <button
                  type="button"
                  className="inline-flex size-11 shrink-0 items-center justify-center text-fg-subtle hover:text-fg"
                  aria-label={t('xArtist.featuredRemove', { name: a.name })}
                  onClick={() => set(list.filter((x) => x.id !== a.id))}
                >
                  <X className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {list.length < ROSTER_MAX && (
        <EntityPicker
          // Tanlangach maydon tozalanadi va keyingisini yozish mumkin
          key={list.length}
          kind="artist"
          value={null}
          onChange={(a) => a && set([...list, a])}
          search={gapsApi().searchArtists}
          exclude={list.map((a) => a.id)}
          placeholder={t(list.length ? 'xArtist.addMore' : 'xUpload.artistSearch')}
          label={t('xUpload.artist')}
        />
      )}
      {money &&
        (sharesOk(value) ? (
          <p className="text-xs text-fg-subtle">{t('xArtist.shareHint')}</p>
        ) : (
          <FormError>
            {Number.isNaN(total)
              ? t('xArtist.shareBad')
              : t('xArtist.shareTotal', { total: String(total).replace('.', ',') })}
          </FormError>
        ))}
      {several && value.locked && (
        <p className="text-xs text-fg-subtle">{t('xArtist.shareLocked')}</p>
      )}
      {hint && <p className="text-xs text-fg-subtle">{hint}</p>}
    </div>
  );
}
