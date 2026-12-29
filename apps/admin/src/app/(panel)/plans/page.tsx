'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gift, Pencil, Plus, Users } from 'lucide-react';
import { LOCALES, PLAN_CODES, type Plan, type PromoCode } from '@zornavo/shared';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DateInput,
  Field,
  Input,
  PageHeader,
  Skeleton,
  StatusBadge,
  Switch,
  formatDate,
  formatNumber,
  toast,
  todayIn,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi, isMockMode } from '@/lib/api';
import {
  changedFields,
  intIn,
  isEmptyPatch,
  planForm,
  planPatch,
  planValid,
  promoForm,
  promoPayload,
} from '@/lib/edit-forms';
import { useInvalidate, useResource, useUpdateRow } from '@/lib/hooks';
import { CheckGroup, EditButton, FormDialog, LocalizedTitles } from '@/components/edit-form';
import { useSession } from '@/components/session';
import { ResourceTable } from '@/components/resource-table';
import { opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';

function PlanCard({ plan, onEdit }: { plan: Plan; onEdit?: () => void }) {
  const { t, locale } = useT();
  const upd = useUpdateRow('plans');
  const name = plan.name[locale] || t(`plans.names.${plan.code}`);
  return (
    <Card className="flex flex-col">
      <CardHeader
        title={name}
        description={
          <span className="inline-flex items-center gap-1">
            <Users className="size-3.5" /> {t('plans.members', { count: plan.maxMembers })}
          </span>
        }
        action={
          <Switch
            checked={plan.active}
            aria-label={`${name}: ${t('plans.active')}`}
            onCheckedChange={(v) =>
              upd(
                plan.code,
                { active: v },
                {
                  message: t('plans.savedPlan'),
                  undoLabel: t('common.undo'),
                  before: { active: plan.active },
                },
              )
            }
          />
        }
      />
      <CardBody className="flex flex-1 flex-col gap-3">
        <dl className="grid flex-1 content-start gap-2 text-sm">
          {plan.prices.map((p) => (
            <div key={p.period} className="flex items-baseline justify-between gap-3">
              <dt className="text-fg-subtle">{t(`xEdit.plans.periods.${p.period}`)}</dt>
              <dd className="text-lg font-bold tabular text-fg">
                {t('xEdit.plans.sum', { amount: formatNumber(p.amountUzs, locale) })}
              </dd>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-fg-subtle">{t('plans.trialDays')}</dt>
            <dd className="tabular text-fg">{plan.trialDays}</dd>
          </div>
        </dl>
        {onEdit && (
          <Button variant="secondary" aria-label={`${t('common.edit')}: ${name}`} onClick={onEdit}>
            <Pencil /> {t('common.edit')}
          </Button>
        )}
      </CardBody>
    </Card>
  );
}

function PlanDialog({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const { t, locale } = useT();
  const invalidate = useInvalidate();
  const [f, setF] = useState(() => planForm(plan));
  const digits = (v: string) => v.replace(/\D/g, '');
  const save = async () => {
    const patch = planPatch(plan, f);
    if (isEmptyPatch(patch)) return;
    // Namuna rejimida narxlar ro'yxati almashtiriladi, serverda esa davr bo'yicha birlashtiriladi.
    const prices =
      isMockMode() && patch.prices
        ? plan.prices.map((p) => patch.prices!.find((x) => x.period === p.period) ?? p)
        : patch.prices;
    await getApi().update('plans', plan.code, { ...patch, ...(prices ? { prices } : {}) });
    toast.success(t('plans.savedPlan'));
    await invalidate('plans');
  };
  return (
    <FormDialog
      title={t('xEdit.plans.edit', { name: plan.name[locale] })}
      valid={planValid(f)}
      onSave={save}
      onClose={onClose}
    >
      <LocalizedTitles
        label={t('cols.name')}
        title={f.name}
        locales={[...LOCALES]}
        maxLength={80}
        onTitle={(name) => setF({ ...f, name })}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {f.prices.map((p) => (
          <Field
            key={p.period}
            label={t(`xEdit.plans.price.${p.period}`)}
            error={
              !intIn(p.amount, 0, 100_000_000)
                ? t('xEdit.range', { min: 0, max: formatNumber(100_000_000, locale) })
                : undefined
            }
          >
            <Input
              inputMode="numeric"
              value={p.amount}
              onChange={(e) =>
                setF({
                  ...f,
                  prices: f.prices.map((x) =>
                    x.period === p.period ? { ...x, amount: digits(e.target.value) } : x,
                  ),
                })
              }
            />
          </Field>
        ))}
        <Field
          label={t('xEdit.plans.maxMembers')}
          error={!intIn(f.maxMembers, 1, 6) ? t('xEdit.range', { min: 1, max: 6 }) : undefined}
        >
          <Input
            inputMode="numeric"
            value={f.maxMembers}
            onChange={(e) => setF({ ...f, maxMembers: digits(e.target.value) })}
          />
        </Field>
        <Field
          label={t('plans.trialDays')}
          error={!intIn(f.trialDays, 0, 90) ? t('xEdit.range', { min: 0, max: 90 }) : undefined}
        >
          <Input
            inputMode="numeric"
            value={f.trialDays}
            onChange={(e) => setF({ ...f, trialDays: digits(e.target.value) })}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

function PromoDialog({ row, onClose }: { row: PromoCode | null; onClose: () => void }) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [initial] = useState(() => promoForm(row));
  const [f, setF] = useState(initial);
  const codeOk = !!row || /^[A-Z0-9_-]{4,24}$/.test(f.code);
  const discountOk = intIn(f.discount, 1, 100);
  const used = row?.redemptions ?? 0;
  const maxOk = !f.max || Number(f.max) >= Math.max(1, used);
  const save = async () => {
    if (row) {
      const patch = changedFields(promoPayload(initial), promoPayload(f));
      if (isEmptyPatch(patch)) return;
      await getApi().update('promoCodes', row.code, patch);
    } else {
      await getApi().create('promoCodes', {
        code: f.code,
        ...promoPayload(f),
        redemptions: 0,
        active: true,
      });
    }
    toast.success(t(row ? 'common.saved' : 'common.created'));
    await invalidate('promoCodes');
  };
  const planCodes = PLAN_CODES.filter((c) => c !== 'free' || initial.plans.includes(c));
  return (
    <FormDialog
      title={row ? t('xEdit.promo.edit', { code: row.code }) : t('plans.newPromo')}
      isNew={!row}
      valid={codeOk && discountOk && maxOk}
      onSave={save}
      onClose={onClose}
    >
      {!row && (
        <Field
          label={t('cols.code')}
          hint="A–Z, 0–9, _ -"
          error={f.code && !codeOk ? t('validation.invalid') : undefined}
        >
          <Input
            className="font-mono uppercase"
            value={f.code}
            maxLength={24}
            autoComplete="off"
            onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })}
          />
        </Field>
      )}
      <CheckGroup
        legend={t('xEdit.promo.plans')}
        hint={t('xEdit.promo.plansHint')}
        options={planCodes.map((c) => ({ value: c, label: t(`plans.names.${c}`) }))}
        value={f.plans}
        onChange={(plans) => setF({ ...f, plans })}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={`${t('cols.discount')} (%)`}
          error={!discountOk ? t('xEdit.range', { min: 1, max: 100 }) : undefined}
        >
          <Input
            inputMode="numeric"
            value={f.discount}
            onChange={(e) => setF({ ...f, discount: e.target.value.replace(/\D/g, '') })}
          />
        </Field>
        <Field
          label={t('xEdit.promo.limit')}
          optionalLabel={t('common.optional')}
          hint={t('xEdit.promo.limitHint')}
          error={!maxOk ? t('xEdit.promo.limitBelowUsed', { count: used }) : undefined}
        >
          <Input
            inputMode="numeric"
            value={f.max}
            onChange={(e) => setF({ ...f, max: e.target.value.replace(/\D/g, '').slice(0, 9) })}
          />
        </Field>
        <Field
          className="sm:col-span-2"
          label={t('xEdit.promo.expires')}
          optionalLabel={t('common.optional')}
          hint={t('xEdit.promo.expiresHint')}
        >
          <DateInput
            value={f.expires}
            min={todayIn()}
            onChange={(v) => setF({ ...f, expires: v })}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

export default function PlansPage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const plans = useResource('plans');
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.settings() });
  const updPromo = useUpdateRow('promoCodes');
  const manage = can('plans.manage');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [promo, setPromo] = useState<PromoCode | 'new' | null>(null);
  const allFree = settings.data?.allFree ?? false;
  return (
    <>
      <PageHeader title={t('plans.title')} description={t('plans.subtitle')} />
      <Card className="mb-6 border-accent/30 bg-accent/[0.04]">
        <CardBody className="flex items-start gap-4">
          <Gift className="mt-0.5 size-6 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-fg">{t('plans.allFree')}</p>
            <p className="text-sm text-fg-muted">{t('plans.allFreeHint')}</p>
          </div>
          {settings.isLoading ? (
            <Skeleton className="h-6 w-11" />
          ) : (
            <Switch
              checked={allFree}
              disabled={!can('settings.manage') || !can('plans.manage')}
              aria-label={t('plans.allFree')}
              onCheckedChange={async (v) => {
                if (!(await stepUp('settings.update'))) return;
                try {
                  // To'rt ko'z: o'zgarish boshqa admin tasdiqlagach qo'llanadi (Xavfsizlik → Tasdiqlashlar).
                  await opsApi().requestAllFree(v);
                  toast.success(t('xOps.approvalSent'), {
                    description: v ? t('plans.allFreeOn') : t('plans.allFreeOff'),
                  });
                  await qc.invalidateQueries({ queryKey: ['res', 'approvals'] });
                } catch (e) {
                  toast.error(errorText(e, t));
                }
              }}
            />
          )}
        </CardBody>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {plans.isLoading &&
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-64 rounded-xl" />)}
        {plans.data?.map((p) => (
          <PlanCard key={p.code} plan={p} onEdit={manage ? () => setPlan(p) : undefined} />
        ))}
      </div>
      <h2 className="mb-3 mt-8 text-lg font-semibold text-fg">{t('plans.promo')}</h2>
      <ResourceTable
        resource="promoCodes"
        label={t('plans.promo')}
        searchText={(p) => p.code}
        toolbar={
          manage && (
            <Button size="sm" onClick={() => setPromo('new')}>
              <Plus /> {t('plans.newPromo')}
            </Button>
          )
        }
        columns={[
          {
            id: 'code',
            header: t('cols.code'),
            primary: true,
            sortValue: (p) => p.code,
            cell: (p) => <span className="font-mono font-semibold text-fg">{p.code}</span>,
          },
          {
            id: 'disc',
            header: t('cols.discount'),
            align: 'right',
            sortValue: (p) => p.discountPercent,
            cell: (p) => `${p.discountPercent}%`,
          },
          {
            id: 'plans',
            header: t('cols.plan'),
            cell: (p) => (
              <span className="flex flex-wrap gap-1">
                {!p.plans.length && t('xEdit.promo.allPlans')}
                {p.plans.map((x) => (
                  <Badge key={x}>{t(`plans.names.${x}`)}</Badge>
                ))}
              </span>
            ),
            hideOnMobile: true,
          },
          {
            id: 'used',
            header: t('cols.used'),
            align: 'right',
            sortValue: (p) => p.redemptions,
            cell: (p) =>
              `${formatNumber(p.redemptions, locale)}${p.maxRedemptions ? ` / ${formatNumber(p.maxRedemptions, locale)}` : ''}`,
          },
          {
            id: 'exp',
            header: t('cols.validUntil'),
            cell: (p) => (p.expiresAt ? formatDate(p.expiresAt, locale) : '∞'),
            hideOnMobile: true,
          },
          {
            id: 'active',
            header: t('cols.status'),
            cell: (p) => <StatusBadge status={p.active ? 'active' : 'inactive'} />,
          },
        ]}
        rowActions={(p: PromoCode) => (
          <>
            {manage && <EditButton name={p.code} onClick={() => setPromo(p)} />}
            <Switch
              checked={p.active}
              aria-label={`${p.code}: ${t('plans.active')}`}
              onCheckedChange={(v) =>
                updPromo(
                  p.code,
                  { active: v },
                  {
                    message: t('common.updated'),
                    undoLabel: t('common.undo'),
                    before: { active: p.active },
                  },
                )
              }
            />
          </>
        )}
      />
      {plan && <PlanDialog key={plan.code} plan={plan} onClose={() => setPlan(null)} />}
      {promo && (
        <PromoDialog
          key={promo === 'new' ? 'new' : promo.code}
          row={promo === 'new' ? null : promo}
          onClose={() => setPromo(null)}
        />
      )}
    </>
  );
}
