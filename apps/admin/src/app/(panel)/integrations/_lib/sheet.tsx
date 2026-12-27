'use client';
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, FlaskConical, History, Lock, TriangleAlert } from 'lucide-react';
import {
  integrationDef,
  integrationFieldSchema,
  isIntegrationId,
  type IntegrationFieldStatus,
  type IntegrationStatus,
} from '@zornavo/shared';
import {
  ApiRequestError,
  Badge,
  Button,
  Callout,
  Checkbox,
  Field,
  formatDateTime,
  Input,
  Select,
  Sheet,
  Skeleton,
  Textarea,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorCode } from '@/lib/errors';
import { integrationsApi } from './api';
import { errorMessage, integrationKey, StatusChips } from './ui';

type FieldKeyLabel = 'integrations.fields.email';

interface Props {
  integration: IntegrationStatus;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onTest: () => void;
  testing: boolean;
}

/**
 * Integratsiya kalitlarini tahrirlash paneli. Sirlar `type=password` maydonlarda, bo'sh qoldirilsa o'zgarmaydi;
 * saqlangandan keyin qayta ko'rsatilmaydi (API ham qaytarmaydi). Saqlash — step-up, to'lovlar — to'rt ko'z.
 */
export function IntegrationSheet({ integration: i, open, onOpenChange, onTest, testing }: Props) {
  const { t, locale } = useT();
  const api = integrationsApi();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const initial = useMemo(
    () =>
      Object.fromEntries(
        i.fields.filter((f) => f.kind === 'public').map((f) => [f.key, f.value ?? '']),
      ),
    [i],
  );
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [clear, setClear] = useState<Set<string>>(new Set());
  const [reveal, setReveal] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setValues(initial);
    setClear(new Set());
    setReveal(new Set());
    setErrors({});
  }, [initial]);

  const history = useQuery({
    queryKey: ['integration-history', i.id],
    queryFn: () => api.history(i.id),
    enabled: open,
  });
  const name = t(`integrations.names.${integrationKey(i.id)}` as 'integrations.names.sms_eskiz');
  const def = isIntegrationId(i.id) ? integrationDef(i.id) : null;
  const label = (key: string) => t(`integrations.fields.${key}` as FieldKeyLabel);

  const changes = () => {
    const out: Record<string, string> = {};
    for (const f of i.fields) {
      if (clear.has(f.key)) continue;
      const v = values[f.key] ?? '';
      if (f.kind === 'secret' ? v !== '' : v !== (initial[f.key] ?? '') && v.trim() !== '')
        out[f.key] = v;
    }
    return out;
  };
  const dirty = Object.keys(changes()).length > 0 || clear.size > 0;

  const validate = (out: Record<string, string>) => {
    const errs: Record<string, string> = {};
    for (const [k, v] of Object.entries(out)) {
      const fd = def?.fields.find((f) => f.key === k);
      if (fd && !integrationFieldSchema(fd).safeParse(v).success)
        errs[k] = t('integrations.invalidField');
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const save = async () => {
    const out = changes();
    if (!Object.keys(out).length && !clear.size) {
      toast.info(t('integrations.noChanges'));
      return;
    }
    if (!validate(out)) return;
    if (!(await stepUp('integrations.update'))) return;
    setSaving(true);
    try {
      const r = await api.update(i.id, {
        values: out,
        clear: [...clear],
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      if ('approvalRequired' in r) toast.success(t('integrations.sentForApproval'));
      else toast.success(t('integrations.saved'));
      setValues((v) =>
        Object.fromEntries(
          Object.entries(v).map(([k, x]) => [
            k,
            i.fields.find((f) => f.key === k)?.kind === 'secret' ? '' : x,
          ]),
        ),
      );
      setReason('');
      void qc.invalidateQueries({ queryKey: ['integrations'] });
      void qc.invalidateQueries({ queryKey: ['integration-history', i.id] });
      void qc.invalidateQueries({ queryKey: ['res', 'approvals'] });
    } catch (e) {
      if (
        e instanceof ApiRequestError &&
        e.code === 'INVALID_INTEGRATION_VALUE' &&
        Array.isArray(e.details)
      ) {
        setErrors(
          Object.fromEntries(
            (e.details as { field: string }[]).map((d) => [
              d.field,
              t('integrations.invalidField'),
            ]),
          ),
        );
      }
      toast.error(errorMessage(t, errorCode(e)));
    } finally {
      setSaving(false);
    }
  };

  const footer = i.readOnly ? (
    <Button variant="secondary" onClick={() => onOpenChange(false)}>
      {t('common.close')}
    </Button>
  ) : (
    <>
      <Button variant="secondary" onClick={() => onOpenChange(false)}>
        {t('common.cancel')}
      </Button>
      {i.test !== 'none' && (
        <Button
          variant="secondary"
          onClick={onTest}
          loading={testing}
          disabled={!i.configured || dirty}
        >
          <FlaskConical /> {t('integrations.test')}
        </Button>
      )}
      <Button onClick={() => void save()} loading={saving} disabled={!dirty || !!i.pendingApproval}>
        <Lock /> {i.fourEyes ? t('integrations.saveForApproval') : t('integrations.save')}
      </Button>
    </>
  );

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={name}
      description={t(
        `integrations.descriptions.${integrationKey(i.id)}` as 'integrations.descriptions.sms_eskiz',
      )}
      footer={footer}
      closeLabel={t('common.close')}
      width="max-w-2xl"
    >
      <div className="flex flex-col gap-5">
        <StatusChips integration={i} />
        {i.readOnly ? (
          <Callout tone="info">{t('integrations.serverNote')}</Callout>
        ) : (
          <Callout tone="warning" icon={<TriangleAlert />}>
            {t('integrations.showOnce')}
          </Callout>
        )}
        {i.fourEyes && !i.readOnly && (
          <Callout tone="accent">{t('integrations.fourEyesNote')}</Callout>
        )}
        {i.pendingApproval && (
          <Callout tone="warning">
            {t('integrations.pendingNote', {
              date: formatDateTime(i.pendingApproval.requestedAt, locale),
            })}
          </Callout>
        )}

        <form
          className="flex flex-col gap-4"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {i.fields.map((f) => (
            <FieldRow
              key={f.key}
              field={f}
              label={label(f.key)}
              readOnly={i.readOnly}
              value={values[f.key] ?? ''}
              error={errors[f.key]}
              cleared={clear.has(f.key)}
              revealed={reveal.has(f.key)}
              onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))}
              onToggleClear={(on) => setClear((s) => toggle(s, f.key, on))}
              onToggleReveal={() => setReveal((s) => toggle(s, f.key, !s.has(f.key)))}
            />
          ))}
          {i.fourEyes && !i.readOnly && (
            <Field label={t('integrations.reason')} optionalLabel={t('common.optional')}>
              <Textarea
                value={reason}
                maxLength={500}
                rows={2}
                placeholder={t('integrations.reasonPlaceholder')}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          )}
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>

        {i.lastTest && (
          <p className="text-sm text-fg-subtle">
            {t('integrations.lastTest', { date: formatDateTime(i.lastTest.at, locale) })} —{' '}
            <span className={i.lastTest.ok ? 'text-success' : 'text-danger'}>
              {t(`integrations.testCodes.${i.lastTest.code}` as 'integrations.testCodes.OK')}
            </span>
            {i.lastTest.detail ? ` · ${i.lastTest.detail}` : ''}
          </p>
        )}

        {!i.readOnly && (
          <section aria-labelledby="int-history" className="border-t border-line pt-4">
            <h3
              id="int-history"
              className="mb-3 inline-flex items-center gap-2 text-sm font-semibold text-fg"
            >
              <History className="size-4 text-fg-subtle" aria-hidden="true" />
              {t('integrations.history')}
            </h3>
            {history.isLoading && <Skeleton className="h-16" />}
            {history.data && history.data.length === 0 && (
              <p className="text-sm text-fg-subtle">{t('integrations.noHistory')}</p>
            )}
            <ol className="flex flex-col gap-2">
              {history.data?.map((h) => (
                <li key={h.id} className="rounded-lg border border-line px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-fg">
                      {t(
                        `integrations.actions.${h.action}` as 'integrations.actions.integrations.update',
                      ) || h.action}
                    </span>
                    <time className="text-xs text-fg-subtle" dateTime={h.at}>
                      {formatDateTime(h.at, locale)}
                    </time>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-fg-subtle">
                    {h.actorUserId && (
                      <span className="font-mono">{h.actorUserId.slice(0, 8)}</span>
                    )}
                    {h.changedFields.map((k) => (
                      <Badge key={`c-${k}`} tone="neutral">
                        {label(k)}
                      </Badge>
                    ))}
                    {h.clearedFields.map((k) => (
                      <Badge key={`x-${k}`} tone="danger">
                        − {label(k)}
                      </Badge>
                    ))}
                    {h.testCode && (
                      <Badge tone={h.testCode === 'OK' ? 'success' : 'danger'}>
                        {t(`integrations.testCodes.${h.testCode}` as 'integrations.testCodes.OK')}
                      </Badge>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </Sheet>
  );
}

function toggle(s: Set<string>, key: string, on: boolean) {
  const n = new Set(s);
  if (on) n.add(key);
  else n.delete(key);
  return n;
}

function FieldRow(props: {
  field: IntegrationFieldStatus;
  label: string;
  readOnly: boolean;
  value: string;
  error?: string;
  cleared: boolean;
  revealed: boolean;
  onChange: (v: string) => void;
  onToggleClear: (on: boolean) => void;
  onToggleReveal: () => void;
}) {
  const { t, locale } = useT();
  const { field: f, readOnly, value, cleared } = props;
  const sourceText = t(`integrations.source.${f.source}`);
  const meta = [
    t('integrations.fieldStatus', { source: sourceText }),
    f.last4 ? t('integrations.last4', { last4: f.last4 }) : null,
    f.updatedAt ? t('integrations.updatedAt', { date: formatDateTime(f.updatedAt, locale) }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const aside = (
    <span className="flex items-center gap-1.5">
      {f.configured ? (
        <Badge tone={f.source === 'db' ? 'accent' : 'info'}>
          {f.source === 'db' ? t('integrations.chips.db') : t('integrations.chips.env')}
        </Badge>
      ) : (
        <Badge tone="neutral">{t('integrations.chips.notConfigured')}</Badge>
      )}
    </span>
  );

  if (readOnly) {
    return (
      <Field label={props.label} labelAside={aside} hint={meta}>
        <Input
          value={f.configured ? '••••••••' : ''}
          placeholder={t('integrations.emptyPlaceholder')}
          readOnly
          disabled
        />
      </Field>
    );
  }

  const optional = f.required ? undefined : t('common.optional');
  const secretPlaceholder = f.configured
    ? t('integrations.keepPlaceholder')
    : t('integrations.emptyPlaceholder');
  let control;
  if (f.format === 'select' && f.options) {
    control = (
      <Select
        value={value || undefined}
        onValueChange={props.onChange}
        options={f.options.map((o) => ({ value: o, label: o }))}
        placeholder={t('common.select')}
        disabled={cleared}
      />
    );
  } else if (f.format === 'multiline') {
    control = (
      <Textarea
        value={value}
        rows={5}
        spellCheck={false}
        autoComplete="off"
        className={`font-mono text-xs ${f.kind === 'secret' && !props.revealed && value ? '[-webkit-text-security:disc]' : ''}`}
        placeholder={f.kind === 'secret' ? secretPlaceholder : undefined}
        disabled={cleared}
        onChange={(e) => props.onChange(e.target.value)}
      />
    );
  } else {
    control = (
      <Input
        type={f.kind === 'secret' && !props.revealed ? 'password' : 'text'}
        inputMode={f.format === 'port' ? 'numeric' : undefined}
        value={value}
        autoComplete={f.kind === 'secret' ? 'new-password' : 'off'}
        spellCheck={false}
        className={
          f.kind === 'secret' || f.format === 'url' || f.format === 'host' ? 'font-mono' : undefined
        }
        placeholder={f.kind === 'secret' ? secretPlaceholder : t('integrations.emptyPlaceholder')}
        disabled={cleared}
        onChange={(e) => props.onChange(e.target.value)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Field
        label={props.label}
        optionalLabel={optional}
        labelAside={aside}
        hint={meta}
        error={props.error}
      >
        {control}
      </Field>
      <div className="flex flex-wrap items-center gap-4">
        {f.kind === 'secret' && (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs text-fg-subtle hover:text-fg"
            onClick={props.onToggleReveal}
            aria-pressed={props.revealed}
          >
            {props.revealed ? (
              <EyeOff className="size-3.5" aria-hidden="true" />
            ) : (
              <Eye className="size-3.5" aria-hidden="true" />
            )}
            {props.revealed ? t('integrations.hide') : t('integrations.show')}
          </button>
        )}
        {f.source === 'db' && (
          <label
            className="inline-flex items-center gap-2 text-xs text-fg-subtle"
            title={t('integrations.clearHint')}
          >
            <Checkbox
              checked={cleared}
              onCheckedChange={(c) => props.onToggleClear(c === true)}
              aria-label={`${t('integrations.clear')}: ${props.label}`}
            />
            {t('integrations.clear')}
          </label>
        )}
      </div>
    </div>
  );
}
