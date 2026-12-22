'use client';
import { useState } from 'react';
import { Flag } from 'lucide-react';
import { LOCALES, type FeatureFlag } from '@zornavo/shared';
import { Badge, Button, Card, CardBody, Checkbox, Dialog, DialogContent, Field, LOCALE_LABELS, PageHeader, Skeleton, Switch, formatRelative } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useResource, useUpdateRow } from '@/lib/hooks';

const PLATFORMS = ['android', 'ios', 'web'] as const;
const PLANS = ['free', 'individual', 'duo', 'family', 'student'] as const;

export default function FlagsPage() {
  const { t, locale } = useT();
  const q = useResource('flags');
  const upd = useUpdateRow('flags');
  const [edit, setEdit] = useState<FeatureFlag | null>(null);
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <>
      <PageHeader title={t('flags.title')} description={t('flags.subtitle')} />
      <div className="flex flex-col gap-3">
        {q.isLoading && <Skeleton className="h-60 rounded-xl" />}
        {q.data?.map((f) => (
          <Card key={f.key}>
            <CardBody className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2"><Flag className="size-4 text-fg-subtle" /><span className="font-mono text-sm font-semibold text-fg">{f.key}</span></p>
                <p className="mt-0.5 text-sm text-fg-muted">{f.description}</p>
                <p className="mt-2 flex flex-wrap gap-1">
                  {[...f.targeting.platforms, ...f.targeting.locales.map((l) => LOCALE_LABELS[l].short), ...f.targeting.plans].map((x) => <Badge key={x}>{x}</Badge>)}
                  {!f.targeting.platforms.length && !f.targeting.locales.length && !f.targeting.plans.length && <Badge>{t('flags.allUsers')}</Badge>}
                  <span className="ml-1 text-xs text-fg-subtle">{formatRelative(f.updatedAt, locale)}</span>
                </p>
              </div>
              <div className="flex items-center gap-3 lg:w-72">
                <label className="flex flex-1 flex-col gap-1 text-xs text-fg-subtle">
                  <span className="flex justify-between"><span>{t('flags.rollout')}</span><span className="font-semibold tabular text-fg">{f.rolloutPercent}%</span></span>
                  <input type="range" min={0} max={100} step={5} disabled={!f.enabled} defaultValue={f.rolloutPercent} aria-label={`${f.key}: ${t('flags.rollout')}`} className="h-11 w-full accent-[#facc15] disabled:opacity-40"
                    onPointerUp={(e) => upd(f.key, { rolloutPercent: Number(e.currentTarget.value) }, { message: t('flags.saved'), undoLabel: t('common.undo'), before: { rolloutPercent: f.rolloutPercent } })}
                    onKeyUp={(e) => { if (e.key.startsWith('Arrow')) upd(f.key, { rolloutPercent: Number(e.currentTarget.value) }, { message: t('flags.saved') }); }} />
                </label>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => setEdit(f)}>{t('common.edit')}</Button>
                <Switch checked={f.enabled} aria-label={`${f.key}`} onCheckedChange={(v) => upd(f.key, { enabled: v }, { message: t('flags.saved'), undoLabel: t('common.undo'), before: { enabled: f.enabled } })} />
              </div>
            </CardBody>
          </Card>
        ))}
      </div>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent title={edit.key} description={edit.description} closeLabel={t('common.close')} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>{t('common.cancel')}</Button><Button onClick={() => { upd(edit.key, { targeting: edit.targeting }, { message: t('flags.saved') }); setEdit(null); }}>{t('common.save')}</Button></>}>
            <div className="flex flex-col gap-4">
              {([['platforms', PLATFORMS, (x: string) => x], ['locales', LOCALES, (x: string) => LOCALE_LABELS[x as (typeof LOCALES)[number]].name], ['plans', PLANS, (x: string) => x]] as const).map(([key, opts, label]) => (
                <Field key={key} label={t(`flags.${key}`)} hint={t('flags.allUsers')}>
                  <div className="flex flex-wrap gap-x-4">
                    {opts.map((o) => (
                      <label key={o} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-fg">
                        <Checkbox checked={(edit.targeting[key] as string[]).includes(o)} onCheckedChange={() => setEdit({ ...edit, targeting: { ...edit.targeting, [key]: toggle(edit.targeting[key] as string[], o) } })} /> {label(o)}
                      </label>
                    ))}
                  </div>
                </Field>
              ))}
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
