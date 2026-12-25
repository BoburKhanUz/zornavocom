'use client';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, RefreshCw } from 'lucide-react';
import {
  OQIM_ACCESS_MODES,
  audioFeaturesConfigSchema,
  oqimConfigSchema,
  type AudioFeaturesConfig,
  type OqimAccessMode,
  type OqimConfig,
} from '@zornavo/shared';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Field,
  Input,
  Select,
  Skeleton,
  Textarea,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { oqimAdminApi } from '@/lib/api-ext/oqim';
import { errorText } from '@/lib/api-ext/error-text';

const CONFIG_NUMBERS = [
  'startBatchSize',
  'batchSize',
  'sessionTtlHours',
  'maxPerArtistPerBatch',
  'earlySkipSec',
  'weightDecay',
  'adaptationStrength',
  'unknownPenalty',
  'jitter',
  'poolPerSource',
  'minMatches',
] as const;
const AUDIO_NUMBERS = ['analyzeSeconds', 'bpmConfidenceMin', 'backfillBatch'] as const;
type AdvancedKeys =
  'feedback' | 'familiarity' | 'activities' | 'moods' | 'languages' | 'relaxOrder';
const advancedOf = (c: OqimConfig) => {
  const { feedback, familiarity, activities, moods, languages, relaxOrder } = c;
  return JSON.stringify(
    { feedback, familiarity, activities, moods, languages, relaxOrder },
    null,
    2,
  );
};

/** Sozlamalar sahifasidagi "Mening to'lqinim" bo'limi (asosiy formadan mustaqil — `<form>` ichida, shuning uchun tugmalar `type="button"`). */
export function OqimSettingsPanel({ canManageOps }: { canManageOps: boolean }) {
  const { t } = useT();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const api = oqimAdminApi();
  const q = useQuery({ queryKey: ['oqim', 'settings'], queryFn: () => api.settings() });
  const [access, setAccess] = useState<OqimAccessMode>('premium');
  const [config, setConfig] = useState<OqimConfig | null>(null);
  const [audio, setAudio] = useState<AudioFeaturesConfig | null>(null);
  const [advanced, setAdvanced] = useState('');
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!q.data) return;
    setAccess(q.data.access);
    setConfig(q.data.config);
    setAudio(q.data.audioFeatures);
    setAdvanced(advancedOf(q.data.config));
  }, [q.data]);

  if (q.isLoading || !config || !audio || !q.data) return <Skeleton className="h-96 rounded-xl" />;

  let advancedParsed: Pick<OqimConfig, AdvancedKeys> | null = null;
  try {
    advancedParsed = JSON.parse(advanced) as Pick<OqimConfig, AdvancedKeys>;
  } catch {
    advancedParsed = null;
  }
  const merged = oqimConfigSchema.safeParse({ ...config, ...(advancedParsed ?? {}) });
  const audioParsed = audioFeaturesConfigSchema.safeParse(audio);
  const valid = Boolean(advancedParsed) && merged.success && audioParsed.success;

  const save = async () => {
    if (!valid || !merged.success || !audioParsed.success) return;
    if (!(await stepUp('settings.update'))) return;
    const changes: Parameters<typeof api.save>[0] = [];
    if (access !== q.data.access) changes.push({ key: 'oqim_access', value: access });
    if (JSON.stringify(merged.data) !== JSON.stringify(q.data.config))
      changes.push({ key: 'oqim_config', value: merged.data });
    if (JSON.stringify(audioParsed.data) !== JSON.stringify(q.data.audioFeatures))
      changes.push({ key: 'audio_features_config', value: audioParsed.data });
    if (!changes.length) return;
    setBusy(true);
    try {
      const r = await api.save(changes);
      void qc.invalidateQueries({ queryKey: ['oqim', 'settings'] });
      void qc.invalidateQueries({ queryKey: ['res', 'approvals'] });
      if (r.pending.length) toast.success(t('settings.sentForApproval'));
      else toast.success(t('xOqim.saved'));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const backfill = async () => {
    if (!(await stepUp('ops.manage'))) return;
    try {
      await api.backfill(force);
      toast.success(t('xOqim.backfillQueued'));
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const numField = <K extends string>(
    key: K,
    value: number,
    onChange: (v: number) => void,
    invalid: boolean,
  ) => (
    <Field
      key={key}
      label={t(`xOqim.fields.${key}` as 'xOqim.fields.batchSize')}
      error={invalid ? t('validation.invalid') : undefined}
    >
      <Input
        type="number"
        step="any"
        inputMode="decimal"
        className="tabular"
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))}
      />
    </Field>
  );
  const configIssue = (k: string) =>
    !merged.success && merged.error.issues.some((i) => i.path[0] === k);
  const audioIssue = (k: string) =>
    !audioParsed.success && audioParsed.error.issues.some((i) => i.path[0] === k);

  return (
    <div className="flex flex-col gap-4" data-testid="oqim-admin">
      <Card>
        <CardHeader
          title={t('xOqim.title')}
          description={t('xOqim.hint')}
          action={
            <Button type="button" onClick={() => void save()} disabled={!valid} loading={busy}>
              <Lock /> {t('xOqim.save')}
            </Button>
          }
        />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label={t('xOqim.access')} hint={t('xOqim.accessHint')}>
            <Select
              value={access}
              onValueChange={(v) => setAccess(v as OqimAccessMode)}
              options={OQIM_ACCESS_MODES.map((m) => ({
                value: m,
                label: t(`xOqim.accessModes.${m}`),
              }))}
            />
          </Field>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t('xOqim.batching')} />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          {CONFIG_NUMBERS.map((k) =>
            numField(k, config[k], (v) => setConfig({ ...config, [k]: v }), configIssue(k)),
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t('xOqim.advanced')} description={t('xOqim.advancedHint')} />
        <CardBody>
          <Textarea
            rows={14}
            spellCheck={false}
            className="font-mono text-xs"
            value={advanced}
            onChange={(e) => setAdvanced(e.target.value)}
            aria-invalid={!advancedParsed || !merged.success}
            aria-label={t('xOqim.advanced')}
          />
          {(!advancedParsed || !merged.success) && (
            <p role="alert" className="mt-1 text-xs text-red-400">
              {t('xOqim.invalidJson')}
            </p>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t('xOqim.audio')} />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          {AUDIO_NUMBERS.map((k) =>
            numField(k, audio[k], (v) => setAudio({ ...audio, [k]: v }), audioIssue(k)),
          )}
          {canManageOps && (
            <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
              <Button type="button" variant="secondary" onClick={() => void backfill()}>
                <RefreshCw /> {t('xOqim.backfill')}
              </Button>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-fg">
                <Checkbox checked={force} onCheckedChange={(v) => setForce(v === true)} />
                {t('xOqim.backfillForce')}
              </label>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
