'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2, Unlink } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  formatDate,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useResource } from '@/lib/hooks';
import { gapsApi, type LabelArtistLink, type PickOption } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';
import { EntityPicker } from '@/components/entity-picker';

/** Leybl ↔ artist bog'lanishlari: ro'yxat, bog'lash (ruxsatlar bilan) va sabab bilan uzish. */
export function LabelArtistsCard() {
  const { t, locale } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const labels = useResource('labels');
  const [labelFilter, setLabelFilter] = useState('all');
  const links = useQuery({
    queryKey: ['label-artists', labelFilter],
    queryFn: () => gapsApi().labelArtists(labelFilter === 'all' ? undefined : labelFilter),
  });
  const [linkOpen, setLinkOpen] = useState(false);
  const [form, setForm] = useState<{
    labelId: string;
    artist: PickOption | null;
    canUpload: boolean;
    canEditProfile: boolean;
    canViewRevenue: boolean;
  }>({ labelId: '', artist: null, canUpload: true, canEditProfile: true, canViewRevenue: false });
  const [unlink, setUnlink] = useState<LabelArtistLink | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const labelOptions = (labels.data ?? []).map((l) => ({ value: l.id, label: l.name }));
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['label-artists'] }),
      qc.invalidateQueries({ queryKey: ['res', 'labels'] }),
    ]);
  const submitLink = async () => {
    const labelId = form.labelId || labelOptions[0]?.value;
    if (!labelId || !form.artist || !(await stepUp('partners.link'))) return;
    setBusy(true);
    try {
      await gapsApi().linkLabelArtist({
        labelId,
        artistId: form.artist.id,
        canUpload: form.canUpload,
        canEditProfile: form.canEditProfile,
        canViewRevenue: form.canViewRevenue,
      });
      toast.success(t('xGaps.labels.linked'));
      setLinkOpen(false);
      setForm({
        labelId: '',
        artist: null,
        canUpload: true,
        canEditProfile: true,
        canViewRevenue: false,
      });
      await refresh();
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const submitUnlink = async () => {
    if (!unlink || reason.trim().length < 3 || !(await stepUp('partners.link'))) return;
    setBusy(true);
    try {
      await gapsApi().unlinkLabelArtist(unlink.id, reason.trim());
      toast.success(t('xGaps.labels.unlinked'));
      setUnlink(null);
      setReason('');
      await refresh();
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const perms = (l: LabelArtistLink) =>
    [
      l.canUpload && t('xGaps.labels.canUpload'),
      l.canEditProfile && t('xGaps.labels.canEditProfile'),
      l.canViewRevenue && t('xGaps.labels.canViewRevenue'),
    ].filter(Boolean) as string[];
  return (
    <Card className="mt-4">
      <CardHeader
        title={t('xGaps.labels.title')}
        description={t('xGaps.labels.subtitle')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              size="sm"
              value={labelFilter}
              onValueChange={setLabelFilter}
              aria-label={t('cols.label')}
              options={[{ value: 'all', label: t('common.all') }, ...labelOptions]}
            />
            {can('partners.manage') && (
              <Button size="sm" onClick={() => setLinkOpen(true)}>
                <Link2 /> {t('xGaps.labels.link')}
              </Button>
            )}
          </div>
        }
      />
      {links.isLoading ? (
        <div className="p-5">
          <Skeleton className="h-24" />
        </div>
      ) : !links.data?.length ? (
        <EmptyState icon={<Link2 />} title={t('xGaps.labels.empty')} />
      ) : (
        <ul className="divide-y divide-line text-sm">
          {links.data.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
              <span className="min-w-0 flex-1">
                <span className="font-medium text-fg">{l.artist}</span>{' '}
                <span className="text-fg-subtle">→ {l.label}</span>
                <span className="mt-1 flex flex-wrap gap-1">
                  {perms(l).map((p) => (
                    <Badge key={p} tone="info">
                      {p}
                    </Badge>
                  ))}
                </span>
                {l.endedReason && (
                  <span className="mt-1 block text-xs text-fg-subtle">
                    {t('xGaps.labels.endedBecause', { reason: l.endedReason })}
                  </span>
                )}
              </span>
              <span className="text-xs text-fg-subtle">
                {formatDate(l.startedAt, locale)}
                {l.endedAt ? ` – ${formatDate(l.endedAt, locale)}` : ''}
              </span>
              <StatusBadge status={l.status === 'active' ? 'active' : 'inactive'} />
              {l.status === 'active' && can('partners.manage') && (
                <Button
                  size="sm"
                  variant="danger-ghost"
                  onClick={() => {
                    setUnlink(l);
                    setReason('');
                  }}
                >
                  <Unlink /> {t('xGaps.labels.unlink')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
        <DialogContent
          title={t('xGaps.labels.link')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setLinkOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                disabled={!form.artist || !labelOptions.length}
                loading={busy}
                onClick={() => void submitLink()}
              >
                <Link2 /> {t('xGaps.labels.link')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4">
            <Field label={t('cols.label')}>
              <Select
                value={form.labelId || labelOptions[0]?.value || ''}
                onValueChange={(v) => setForm({ ...form, labelId: v })}
                options={labelOptions}
              />
            </Field>
            <Field label={t('cols.artist')}>
              <EntityPicker
                kind="artist"
                value={form.artist}
                onChange={(artist) => setForm({ ...form, artist })}
                search={(q) => gapsApi().searchArtists(q)}
                placeholder={t('xGaps.common.searchArtist')}
              />
            </Field>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium text-fg">
                {t('xGaps.labels.permissions')}
              </legend>
              {(['canUpload', 'canEditProfile', 'canViewRevenue'] as const).map((k) => (
                <label key={k} className="flex items-center gap-2 text-sm text-fg-muted">
                  <Checkbox
                    checked={form[k]}
                    onCheckedChange={(v) => setForm({ ...form, [k]: v === true })}
                    aria-label={t(`xGaps.labels.${k}`)}
                  />{' '}
                  {t(`xGaps.labels.${k}`)}
                </label>
              ))}
            </fieldset>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!unlink} onOpenChange={(o) => !o && setUnlink(null)}>
        <DialogContent
          title={`${t('xGaps.labels.unlink')}: ${unlink?.artist ?? ''} → ${unlink?.label ?? ''}`}
          description={t('xGaps.labels.unlinkHint')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setUnlink(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={reason.trim().length < 3}
                loading={busy}
                onClick={() => void submitUnlink()}
              >
                <Unlink /> {t('xGaps.labels.unlink')}
              </Button>
            </>
          }
        >
          <Field
            label={t('xGaps.common.reason')}
            error={
              reason && reason.trim().length < 3 ? t('xGaps.common.reasonMin', { n: 3 }) : undefined
            }
          >
            <Textarea
              rows={2}
              maxLength={255}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
