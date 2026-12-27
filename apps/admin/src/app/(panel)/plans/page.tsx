'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gift, Plus, Users } from 'lucide-react';
import { promoCodeSchema, type Plan, type PromoCode } from '@zornavo/shared';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Dialog,
  DialogContent,
  Field,
  Input,
  PageHeader,
  Skeleton,
  StatusBadge,
  Switch,
  formatDate,
  formatNumber,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useResource, useUpdateRow } from '@/lib/hooks';
import { useSession } from '@/components/session';
import { ResourceTable } from '@/components/resource-table';
import { opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';

function PlanCard({ plan }: { plan: Plan }) {
  const { t, locale } = useT();
  const upd = useUpdateRow('plans');
  const [price, setPrice] = useState(String(plan.prices[0]?.amountUzs ?? 0));
  const [trial, setTrial] = useState(String(plan.trialDays));
  const dirty = price !== String(plan.prices[0]?.amountUzs) || trial !== String(plan.trialDays);
  const valid = /^\d+$/.test(price) && /^\d+$/.test(trial) && Number(trial) <= 90;
  return (
    <Card>
      <CardHeader
        title={t(`plans.names.${plan.code as 'duo'}`)}
        description={
          <span className="inline-flex items-center gap-1">
            <Users className="size-3.5" /> {t('plans.members', { count: plan.maxMembers })}
          </span>
        }
        action={
          <Switch
            checked={plan.active}
            aria-label={`${plan.name[locale]}: ${t('plans.active')}`}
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
      <CardBody className="flex flex-col gap-3">
        <p className="text-3xl font-bold tabular text-fg">
          {formatNumber(Number(price) || 0, locale)}{' '}
          <span className="text-sm font-normal text-fg-subtle">{t('plans.perMonth')}</span>
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('plans.price')}>
            <Input
              inputMode="numeric"
              value={price}
              onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
          <Field label={t('plans.trialDays')} error={Number(trial) > 90 ? '≤ 90' : undefined}>
            <Input
              inputMode="numeric"
              value={trial}
              onChange={(e) => setTrial(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
        </div>
        <Button
          variant="secondary"
          disabled={!dirty || !valid}
          onClick={() =>
            upd(
              plan.code,
              {
                trialDays: Number(trial),
                prices: [
                  { period: 'month', amountUzs: Number(price) },
                  { period: 'year', amountUzs: Number(price) * 10 },
                ],
              },
              { message: t('plans.savedPlan') },
            )
          }
        >
          {t('common.save')}
        </Button>
      </CardBody>
    </Card>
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
  const [open, setOpen] = useState(false);
  const [promo, setPromo] = useState({ code: '', discount: '20', max: '' });
  const parsed = promoCodeSchema.safeParse({
    code: promo.code,
    discountPercent: Number(promo.discount),
    plans: ['individual', 'duo', 'family', 'student'],
    maxRedemptions: promo.max ? Number(promo.max) : null,
    redemptions: 0,
    expiresAt: null,
    active: true,
  });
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
          <PlanCard key={p.code} plan={p} />
        ))}
      </div>
      <h2 className="mb-3 mt-8 text-lg font-semibold text-fg">{t('plans.promo')}</h2>
      <ResourceTable
        resource="promoCodes"
        label={t('plans.promo')}
        searchText={(p) => p.code}
        toolbar={
          can('plans.manage') && (
            <Button size="sm" onClick={() => setOpen(true)}>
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
        )}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={t('plans.newPromo')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                disabled={!parsed.success}
                onClick={async () => {
                  if (!parsed.success) return;
                  try {
                    await api.create('promoCodes', parsed.data);
                    await qc.invalidateQueries({ queryKey: ['res', 'promoCodes'] });
                    setOpen(false);
                    setPromo({ code: '', discount: '20', max: '' });
                    toast.success(t('common.created'));
                  } catch (e) {
                    toast.error(errorText(e, t));
                  }
                }}
              >
                {t('common.create')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              className="sm:col-span-3"
              label={t('cols.code')}
              hint="A–Z, 0–9, _ -"
              error={
                promo.code && !/^[A-Z0-9_-]{4,24}$/.test(promo.code)
                  ? t('validation.invalid')
                  : undefined
              }
            >
              <Input
                className="font-mono uppercase"
                value={promo.code}
                maxLength={24}
                onChange={(e) => setPromo({ ...promo, code: e.target.value.toUpperCase() })}
              />
            </Field>
            <Field label={`${t('cols.discount')} (%)`}>
              <Input
                inputMode="numeric"
                value={promo.discount}
                onChange={(e) =>
                  setPromo({ ...promo, discount: e.target.value.replace(/\D/g, '') })
                }
              />
            </Field>
            <Field
              className="sm:col-span-2"
              label={t('cols.used')}
              optionalLabel={t('common.optional')}
            >
              <Input
                inputMode="numeric"
                value={promo.max}
                placeholder="∞"
                onChange={(e) => setPromo({ ...promo, max: e.target.value.replace(/\D/g, '') })}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
