'use client';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Smartphone } from 'lucide-react';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Skeleton,
  Switch,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { opsApi, type AppVersionRow } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';

const PLATFORMS = ['android', 'ios'] as const;
const SEMVER = /^\d+\.\d+\.\d+$/;

/** Ilova versiyasi talabi: minimal qo'llab-quvvatlanadigan va so'nggi versiya, majburiy yangilash (GET /app-version mijozlar uchun). */
export function AppVersionsCard() {
  const { t } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['app-versions'], queryFn: () => opsApi().appVersions() });
  const [rows, setRows] = useState<Record<string, AppVersionRow>>({});
  useEffect(() => {
    if (!q.data) return;
    const base = Object.fromEntries(
      PLATFORMS.map((p) => [
        p,
        {
          platform: p,
          minSupported: '1.0.0',
          latest: '1.0.0',
          forceUpdate: false,
          storeUrl: null,
          updatedAt: '',
        } as AppVersionRow,
      ]),
    );
    for (const r of q.data) base[r.platform] = r;
    setRows(base);
  }, [q.data]);
  const save = async (p: string) => {
    const r = rows[p];
    if (!r) return;
    try {
      await opsApi().setAppVersion({
        platform: p,
        minSupported: r.minSupported,
        latest: r.latest,
        forceUpdate: r.forceUpdate,
        storeUrl: r.storeUrl,
      });
      await qc.invalidateQueries({ queryKey: ['app-versions'] });
      toast.success(t('xOps.health.saved'));
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const set = (p: string, patch: Partial<AppVersionRow>) =>
    setRows((s) => ({ ...s, [p]: { ...s[p]!, ...patch } }));
  return (
    <Card className="mt-4">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Smartphone className="size-4 text-fg-subtle" /> {t('xOps.health.versions')}
          </span>
        }
      />
      <CardBody className="grid gap-4 lg:grid-cols-2">
        {q.isLoading && <Skeleton className="h-28" />}
        {PLATFORMS.map((p) => {
          const r = rows[p];
          if (!r) return null;
          const ok = SEMVER.test(r.minSupported) && SEMVER.test(r.latest);
          return (
            <div key={p} className="rounded-lg border border-line p-4">
              <p className="mb-3 text-sm font-semibold text-fg">
                {p === 'ios' ? 'iOS' : 'Android'}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('xOps.health.minSupported')}>
                  <Input
                    value={r.minSupported}
                    disabled={!can('ops.manage')}
                    onChange={(e) => set(p, { minSupported: e.target.value.trim() })}
                  />
                </Field>
                <Field label={t('xOps.health.latest')}>
                  <Input
                    value={r.latest}
                    disabled={!can('ops.manage')}
                    onChange={(e) => set(p, { latest: e.target.value.trim() })}
                  />
                </Field>
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm text-fg-muted">
                  <Switch
                    checked={r.forceUpdate}
                    disabled={!can('ops.manage')}
                    onCheckedChange={(v) => set(p, { forceUpdate: v })}
                  />{' '}
                  {t('xOps.health.forceUpdate')}
                </label>
                {can('ops.manage') && (
                  <Button size="sm" disabled={!ok} onClick={() => void save(p)}>
                    {t('xOps.health.save')}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </CardBody>
    </Card>
  );
}
