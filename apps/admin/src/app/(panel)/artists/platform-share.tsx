'use client';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Percent } from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  Skeleton,
  formatDate,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { gapsApi } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { parseSharePercent, shareMonths } from '@/lib/platform-share';
import { useSession } from '@/components/session';

export interface ShareHolder {
  holderType: 'artist' | 'label';
  id: string;
  name: string;
}

/** Jadval katagi: amaldagi platforma ulushi; ruxsati bor xodim bosib o'zgartiradi. */
export function PlatformShareCell({
  holder,
  onOpen,
}: {
  holder: ShareHolder;
  onOpen: (h: ShareHolder) => void;
}) {
  const { t } = useT();
  const { can } = useSession();
  const q = useQuery({
    queryKey: ['platform-shares'],
    queryFn: () => gapsApi().platformShares(),
    enabled: can('royalty.read'),
  });
  if (q.isLoading) return <Skeleton className="ml-auto h-5 w-14" />;
  if (!q.data) return <span className="text-fg-subtle">—</span>;
  const own = q.data.holders.find(
    (h) => h.holderType === holder.holderType && h.holderId === holder.id,
  );
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={t('xShare.open', { name: holder.name })}
      onClick={() => onOpen(holder)}
    >
      <span className="tabular">{(own?.shareBps ?? q.data.standardBps) / 100}%</span>
      {own && <Badge tone="accent">{t('xShare.custom')}</Badge>}
    </Button>
  );
}

/** Artist/leybl uchun alohida platforma ulushi: amaldagi, yangi foiz, qaysi oydan va tarix. */
export function PlatformShareDialog({
  holder,
  onClose,
}: {
  holder: ShareHolder | null;
  onClose: () => void;
}) {
  const { t, locale } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const editable = can('royalty.approve');
  const q = useQuery({
    queryKey: ['platform-share', holder?.holderType, holder?.id],
    queryFn: () => gapsApi().platformShare(holder!.holderType, holder!.id),
    enabled: !!holder,
  });
  const [value, setValue] = useState('');
  const [standard, setStandard] = useState(false);
  const [from, setFrom] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const v = q.data;
  useEffect(() => {
    if (!holder) return;
    setValue('');
    setStandard(false);
    setFrom('');
    setNote('');
  }, [holder]);
  const typed = parseSharePercent(value);
  const bps = standard ? (v?.standardBps ?? null) : typed;
  // Oshirish faqat oldindan xabar muddati tugagan oydan (API ham shuni tekshiradi).
  const raise = !!v && bps !== null && bps > v.currentBps;
  const months = v ? shareMonths(v.currentMonth, raise, v.earliestRaiseMonth) : [];
  const start = months.includes(from) ? from : (months[0] ?? '');
  const month = (m: string) => formatDate(`${m}-01`, locale, { month: 'long', year: 'numeric' });

  const save = async () => {
    if (!holder || !v || bps === null || !(await stepUp('royalty.platformShare'))) return;
    setBusy(true);
    try {
      await gapsApi().setPlatformShare({
        holderType: holder.holderType,
        holderId: holder.id,
        shareBps: standard ? null : bps,
        month: start,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(t('xShare.saved'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['platform-shares'] }),
        qc.invalidateQueries({ queryKey: ['platform-share'] }),
      ]);
      onClose();
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!holder} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={t('xShare.title', { name: holder?.name ?? '' })}
        description={`${t('xShare.hint')} ${t('xShare.labelHint')}`}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {editable ? t('common.cancel') : t('common.close')}
            </Button>
            {editable && (
              <Button disabled={!v || bps === null} loading={busy} onClick={() => void save()}>
                <Percent /> {t('common.save')}
              </Button>
            )}
          </>
        }
      >
        {q.isLoading ? (
          <Skeleton className="h-48" />
        ) : !v ? (
          <p role="alert" className="text-sm text-red-300">
            {errorText(q.error, t)}
          </p>
        ) : (
          <div className="grid gap-4">
            <p className="flex items-center gap-2 text-sm text-fg-muted">
              {t('xShare.now')}:
              <span className="tabular text-base font-semibold text-fg">{v.currentBps / 100}%</span>
              <Badge tone={v.custom ? 'accent' : 'neutral'}>
                {t(v.custom ? 'xShare.custom' : 'xShare.standard')}
              </Badge>
            </p>
            {v.standardUpcoming.map((s) => (
              <p key={s.month} className="text-sm text-fg-muted">
                {t('xShare.standardUpcoming', { month: month(s.month), percent: s.shareBps / 100 })}
              </p>
            ))}
            {editable && (
              <>
                <Field
                  label={t('xShare.percent')}
                  error={!standard && value && typed === null ? t('xShare.invalid') : undefined}
                  hint={
                    bps !== null
                      ? t('xShare.split', { platform: bps / 100, holder: (10_000 - bps) / 100 })
                      : undefined
                  }
                >
                  <Input
                    inputMode="decimal"
                    value={standard ? String(v.standardBps / 100) : value}
                    disabled={standard}
                    placeholder={String(v.currentBps / 100)}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </Field>
                <label className="flex items-center gap-2 text-sm text-fg-muted">
                  <Checkbox
                    checked={standard}
                    onCheckedChange={(c) => setStandard(c === true)}
                    aria-label={t('xShare.useStandard', { percent: v.standardBps / 100 })}
                  />
                  {t('xShare.useStandard', { percent: v.standardBps / 100 })}
                </label>
                <Field
                  label={t('xShare.from')}
                  hint={
                    raise
                      ? t('xShare.raiseHint', {
                          days: v.noticeDays,
                          month: month(v.earliestRaiseMonth),
                          percent: v.currentBps / 100,
                        })
                      : undefined
                  }
                >
                  <Select
                    value={start}
                    onValueChange={setFrom}
                    options={months.map((m) => ({
                      value: m,
                      label:
                        m === v.currentMonth
                          ? t('xShare.thisMonth', { month: month(m) })
                          : month(m),
                    }))}
                  />
                </Field>
                <Field label={t('xShare.note')}>
                  <Input maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
              </>
            )}
            <div>
              <p className="mb-1 text-sm font-medium text-fg">{t('xShare.history')}</p>
              {v.history.length ? (
                <ul className="divide-y divide-line text-sm">
                  {v.history.map((h) => (
                    <li key={h.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                      <span className="tabular font-medium text-fg">
                        {h.shareBps === null ? t('xShare.standard') : `${h.shareBps / 100}%`}
                      </span>
                      <span className="text-fg-muted">
                        {t('xShare.fromMonth', { month: month(h.month) })}
                      </span>
                      {h.note && <span className="break-words text-fg-subtle">{h.note}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-fg-subtle">{t('xShare.none')}</p>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
