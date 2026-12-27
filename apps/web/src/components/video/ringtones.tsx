'use client';

import { RINGTONE_FORMATS, type RingtoneFormat, type RingtoneSummary } from '@zornavo/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, Download, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';
import { Button, buttonClass } from '@/components/ui/button';
import { CoverImage } from '@/components/ui/cover-image';
import { Modal } from '@/components/ui/modal';
import { Tabs, tabPanelProps } from '@/components/ui/tabs';
import { useApiErrorText } from '@/lib/api/error-text';
import { useIsAuthed } from '@/hooks/use-library';
import { api, isApiError } from '@/lib/api';
import {
  detectMobileOs,
  recommendedRingtoneFormat,
  safeFileName,
  type MobileOs,
} from '@/lib/media/media';
import { cn } from '@/lib/utils/cn';
import { formatCompact } from '@/lib/utils/format';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';

const ringtoneQuotaKey = ['ringtones', 'quota'] as const;

/** Imzolangan havolani yuklab olish (yangi varaqsiz). Havola API'dan; foydalanuvchi matni faqat `download` nomida. */
function triggerDownload(url: string, fileName: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFileName(fileName);
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function HowTo({ os }: { os: MobileOs }) {
  const t = useTranslations('ringtone');
  const base = useId();
  const [tab, setTab] = useState<'ios' | 'android'>(os === 'android' ? 'android' : 'ios');
  return (
    <div className="mt-6">
      <h3 className="text-sm font-bold">{t('howTo')}</h3>
      <Tabs
        idBase={base}
        label={t('howTo')}
        value={tab}
        onChange={setTab}
        className="mt-3"
        items={[
          { value: 'ios', label: t('tabIphone') },
          { value: 'android', label: t('tabAndroid') },
        ]}
      />
      <div {...tabPanelProps(base, tab)} className="mt-3 outline-none">
        {tab === 'ios' ? (
          <>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-fg-2">
              <li>{t('ios.step1')}</li>
              <li>{t('ios.step2')}</li>
              <li>{t('ios.step3')}</li>
              <li>{t('ios.step4')}</li>
            </ol>
            <p className="mt-3 text-xs text-fg-3">{t('ios.alt')}</p>
          </>
        ) : (
          <>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-fg-2">
              <li>{t('android.step1')}</li>
              <li>{t('android.step2')}</li>
              <li>{t('android.step3')}</li>
            </ol>
            <p className="mt-3 text-xs text-fg-3">{t('android.note')}</p>
          </>
        )}
      </div>
    </div>
  );
}

/** Yuklab olish oynasi: format (iPhone — M4R, Android — MP3/OGG), limit holati, o'rnatish yo'riqnomasi. */
export function RingtoneDialog({
  ringtone,
  onClose,
}: {
  ringtone: RingtoneSummary | null;
  onClose: () => void;
}) {
  const t = useTranslations('ringtone');
  const tt = useTranslations('toast');
  const errorText = useApiErrorText();
  const qc = useQueryClient();
  const authed = useIsAuthed();
  const [os, setOs] = useState<MobileOs>('other');
  const [format, setFormat] = useState<RingtoneFormat>('mp3');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const detected = detectMobileOs(navigator.userAgent, navigator.maxTouchPoints);
    setOs(detected);
    setFormat(recommendedRingtoneFormat(detected));
  }, []);
  const quota = useQuery({
    queryKey: ringtoneQuotaKey,
    queryFn: () => api.ringtones.quota(),
    enabled: !!ringtone && authed,
  });
  const q = quota.data;
  const exhausted = q && !q.unlimited && (q.remaining ?? 0) <= 0;
  const formats = ringtone ? RINGTONE_FORMATS.filter((f) => ringtone.formats.includes(f)) : [];

  const download = async () => {
    if (!ringtone) return;
    if (!authed) {
      onClose();
      useUi.getState().openLogin('generic');
      return;
    }
    setBusy(true);
    try {
      const res = await api.ringtones.download(ringtone.id, format);
      qc.setQueryData(ringtoneQuotaKey, res.quota);
      triggerDownload(res.url, res.fileName);
      toast({ message: t('started') });
    } catch (e) {
      if (isApiError(e) && e.code === 'RINGTONE_QUOTA_EXCEEDED') void quota.refetch();
      toast({ message: errorText(e) ?? tt('error'), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={!!ringtone}
      onClose={onClose}
      title={t('dialogTitle')}
      description={ringtone?.title}
      className="sm:max-w-lg"
    >
      {ringtone && (
        <div className="mt-5">
          <fieldset>
            <legend className="text-sm font-bold">{t('format')}</legend>
            <div className="mt-2 grid gap-2">
              {formats.map((f) => (
                <label
                  key={f}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-colors',
                    format === f ? 'border-accent bg-accent/10' : 'border-line hover:bg-hover',
                  )}
                >
                  <input
                    type="radio"
                    name="ringtone-format"
                    value={f}
                    checked={format === f}
                    onChange={() => setFormat(f)}
                    className="accent-[var(--color-accent)]"
                  />
                  <span className="font-semibold uppercase">{f}</span>
                  <span className="text-sm text-fg-2">
                    {f === 'm4r' ? t('forIphone') : t('forAndroid')}
                  </span>
                  {f === recommendedRingtoneFormat(os) && os !== 'other' && (
                    <span className="ml-auto rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">
                      {t('recommended')}
                    </span>
                  )}
                </label>
              ))}
            </div>
          </fieldset>
          {!authed ? (
            <p className="mt-4 text-sm text-fg-2">{t('loginRequired')}</p>
          ) : q ? (
            <p
              className={cn(
                'mt-4 flex items-center gap-2 text-sm',
                exhausted ? 'text-danger' : 'text-fg-2',
              )}
            >
              {q.unlimited && <Sparkles className="size-4 text-accent" aria-hidden />}
              {q.unlimited
                ? t('quotaUnlimited')
                : exhausted
                  ? t('quotaEmpty')
                  : t('quotaLeft', {
                      remaining: q.remaining ?? 0,
                      limit: q.limit ?? 0,
                      days: q.periodDays,
                    })}
            </p>
          ) : null}
          {q && !q.unlimited && <p className="mt-1 text-xs text-fg-3">{t('redownloadFree')}</p>}
          <div className="mt-5 flex flex-wrap gap-3">
            <Button
              onClick={() => void download()}
              loading={busy}
              disabled={!formats.length}
              data-autofocus
            >
              <Download className="size-5" aria-hidden />
              {busy ? t('preparing') : t('download')}
            </Button>
            {exhausted && (
              <Link
                href="/premium"
                className={buttonClass({ variant: 'outline' })}
                onClick={onClose}
              >
                {t('goPremium')}
              </Link>
            )}
          </div>
          <HowTo os={os} />
        </div>
      )}
    </Modal>
  );
}

/** Ringtonlar ro'yxati (trek/artist sahifasi): bosilganda yuklab olish oynasi ochiladi. */
export function RingtoneList({
  ringtones,
  title,
  id,
}: {
  ringtones: RingtoneSummary[];
  title: string;
  id: string;
}) {
  const t = useTranslations('ringtone');
  const locale = useLocale();
  const [open, setOpen] = useState<RingtoneSummary | null>(null);
  if (!ringtones.length) return null;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-3 flex items-center gap-2 px-1 text-xl font-bold tracking-tight">
        <BellRing className="size-5 text-accent" aria-hidden />
        {title}
      </h2>
      <ul className="divide-y divide-white/[0.06] rounded-2xl bg-surface">
        {ringtones.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-4 py-3">
            <CoverImage src={r.coverUrl} alt="" className="size-11 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{r.title}</p>
              <p className="truncate text-xs text-fg-2">
                {t('seconds', { sec: r.durationSec })}
                {' • '}
                {t('downloads', { count: formatCompact(r.downloadCount, locale) })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(r)}
              aria-label={t('downloadNamed', { title: r.title })}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/20 px-3 text-sm font-semibold hover:border-white"
            >
              <Download className="size-4" aria-hidden />
              <span className="hidden sm:inline">{t('download')}</span>
            </button>
          </li>
        ))}
      </ul>
      <RingtoneDialog ringtone={open} onClose={() => setOpen(null)} />
    </section>
  );
}
