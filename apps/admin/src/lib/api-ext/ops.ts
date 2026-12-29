/**
 * W5 admin operatsiyalari uchun API qatlami: royalti oqimi, moliya, analitika, reklama, push, tizim, xavfsizlik, audit.
 * Real rejimda `adminHttp()` (cookie sessiya, CSRF, STEP_UP_REQUIRED → avtomatik qayta tasdiqlash). Mock rejimda
 * (`isMockMode()`) umumiy mock API (`getApi()`) ustida soddalashtirilgan javoblar — mock moduli bu faylga import qilinmaydi.
 */
import type {
  AdCreativeView,
  AdStats,
  AnalyticsOverview,
  DashboardSummary,
  FinanceOverview,
  HolderBalanceView,
  PayoutAccountAdmin,
  PayoutAccountAdminDetails,
  PayoutBatchView,
  CampaignChannel,
  PushCampaignDetail,
  RoyaltyPeriodDetail,
  RoyaltyRunDetail,
  RoyaltyRunSummary,
} from '@zornavo/shared';
import type { pushAudienceSchema } from '@zornavo/shared';
import { ApiRequestError, authHeaders, publicEnv } from '@zornavo/panel-ui';
import type { z } from 'zod';
import { adminHttp, getApi, isMockMode } from '../api';

export interface ApprovalAck {
  approvalRequired: true;
  approvalRequest: { id: string; action: string; status: string; summary?: string };
}
export type PushAudience = Omit<z.infer<typeof pushAudienceSchema>, 'inactiveDays'>;
export interface PushCompose {
  name: string;
  title: Record<string, string>;
  body: Record<string, string>;
  deepLink?: string | null;
  audience: PushAudience;
  channels?: CampaignChannel[];
  scheduledAt?: string | null;
}
/** POST /admin/royalties/runs/:id/verify: saqlangan natija qayta hisoblash bilan solishtiriladi. */
export interface RunVerify {
  runId: string;
  storedHash: string;
  currentHash: string;
  inputsMatch: boolean;
  resultMatch: boolean;
}

export interface AuditQuery {
  q?: string;
  action?: string;
  entityType?: string;
  from?: string;
  to?: string;
  limit?: number;
}
export interface IpStatus {
  enabled: boolean;
  enforced: boolean;
  entries: number;
  yourIp: string | null;
  yourIpAllowed: boolean;
}
export interface AppVersionRow {
  platform: string;
  minSupported: string;
  latest: string;
  forceUpdate: boolean;
  storeUrl: string | null;
  updatedAt: string;
}
export interface PayoutBatchRow {
  approvalId: string;
  status: string;
  requestedBy: string;
  requestedAt: string;
  payoutCount: number;
}

const mockAck = (action: string): ApprovalAck => ({
  approvalRequired: true,
  approvalRequest: { id: `apr_${Date.now()}`, action, status: 'pending' },
});
const day = (offset: number) =>
  new Date(Date.now() - offset * 86400_000).toISOString().slice(0, 10);

/** CSV kabi JSON bo'lmagan javoblarni yuklab olish (STEP_UP_REQUIRED bo'lsa xato qaytadi — sahifa step-up so'raydi). */
async function downloadFromApi(
  path: string,
  filename: string,
  query?: Record<string, string | number | undefined>,
): Promise<void> {
  const url = new URL(
    path.replace(/^\//, ''),
    publicEnv.apiUrl.endsWith('/') ? publicEnv.apiUrl : `${publicEnv.apiUrl}/`,
  );
  for (const [k, v] of Object.entries(query ?? {}))
    if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    credentials: 'include',
    headers: { Accept: 'text/csv', ...authHeaders('GET') },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      statusCode?: number;
      code?: string;
      message?: string;
    } | null;
    throw new ApiRequestError(
      res.status,
      body?.code ?? 'HTTP_ERROR',
      body?.message ?? res.statusText,
    );
  }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.rel = 'noopener';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Mock: push kampaniyaning ro'yxatda ko'rinmaydigan maydonlari (4 til, havola, kanallar). */
const pushStore = new Map<string, PushCompose>();
async function pushDetail(api: ReturnType<typeof getApi>, id: string): Promise<PushCampaignDetail> {
  const row = (await api.list('pushCampaigns')).find((x) => x.id === id);
  if (!row) throw new ApiRequestError(404, 'NOT_FOUND', 'mock');
  const saved = pushStore.get(id);
  return {
    id,
    name: saved?.name ?? row.title,
    title: saved?.title ?? { 'uz-Latn': row.title },
    body: saved?.body ?? { 'uz-Latn': row.body },
    deepLink: saved?.deepLink ?? null,
    audience: saved?.audience ?? {
      segment: row.segment,
      locales: [],
      platforms: [],
      plans: [],
    },
    channels: saved?.channels ?? ['push'],
    status: row.status,
    scheduledAt: row.status === 'scheduled' ? row.sendAt : null,
    sentAt: row.status === 'sent' ? row.sendAt : null,
    stats: { targeted: row.reach, sent: row.reach, delivered: 0, opened: row.opened, failed: 0 },
  };
}

const real = () => {
  const c = adminHttp();
  return {
    // ---- dashboard / analitika
    dashboard: () => c.get<DashboardSummary>('/admin/dashboard/summary'),
    analytics: (days: number) =>
      c.get<AnalyticsOverview>('/admin/analytics/overview', { query: { days } }),
    // ---- moliya
    financeOverview: (days: number) =>
      c.get<FinanceOverview>('/admin/finance/overview', { query: { days } }),
    refund: (paymentId: string, body: { reason: string; amountMinor?: string }) =>
      c.post<{ refundId: string; status: string; amountMinor: string }>(
        `/admin/payments/${paymentId}/refund`,
        body,
      ),
    requestAllFree: (enabled: boolean, reason?: string) =>
      c.post<ApprovalAck>('/admin/finance/all-free', { enabled, reason }),
    // ---- royalti
    openPeriod: (month: string) =>
      c.post<RoyaltyPeriodDetail>('/admin/royalties/periods', { month }),
    period: (id: string) => c.get<RoyaltyPeriodDetail>(`/admin/royalties/periods/${id}`),
    syncRevenue: (id: string) =>
      c.post<RoyaltyPeriodDetail>(`/admin/royalties/periods/${id}/sync-revenue`, {}),
    runCalculation: (periodId: string) =>
      c.post<RoyaltyRunSummary>(`/admin/royalties/periods/${periodId}/runs`, { inline: true }),
    run: (runId: string) => c.get<RoyaltyRunDetail>(`/admin/royalties/runs/${runId}`),
    verifyRun: (runId: string) => c.post<RunVerify>(`/admin/royalties/runs/${runId}/verify`, {}),
    requestRunApproval: (runId: string, reason?: string) =>
      c.post<{ id: string }>(`/admin/royalties/runs/${runId}/request-approval`, { reason }),
    closePeriod: (id: string) =>
      c.post<RoyaltyPeriodDetail>(`/admin/royalties/periods/${id}/close`, {}),
    balances: () => c.get<HolderBalanceView[]>('/admin/royalties/balances'),
    requestPayoutExport: (reason?: string) =>
      c.post<{ id: string }>('/admin/royalties/payouts/request-export', { reason }),
    payoutBatches: () => c.get<PayoutBatchRow[]>('/admin/royalties/payout-batches'),
    payoutBatch: (id: string) => c.get<PayoutBatchView>(`/admin/royalties/payout-batches/${id}`),
    downloadPayoutCsv: (id: string) =>
      downloadFromApi(`/admin/royalties/payout-batches/${id}/csv`, `zornavo-payouts-${id}.csv`),
    markPaid: (id: string, externalRef?: string) =>
      c.post<{ paid: number }>(`/admin/royalties/payout-batches/${id}/mark-paid`, { externalRef }),
    // ---- to'lov rekvizitlarini tekshirish (SEC2-N10)
    payoutAccounts: (status: PayoutAccountAdmin['status'] | 'all' = 'pending_verification') =>
      c.get<PayoutAccountAdmin[]>('/admin/payout-accounts', { query: { status, limit: 100 } }),
    payoutAccountDetails: (id: string) =>
      c.get<PayoutAccountAdminDetails>(`/admin/payout-accounts/${id}/details`),
    verifyPayoutAccount: (id: string, note?: string) =>
      c.post<PayoutAccountAdmin>(`/admin/payout-accounts/${id}/verify`, {
        note: note || undefined,
      }),
    rejectPayoutAccount: (id: string, reason: string) =>
      c.post<PayoutAccountAdmin>(`/admin/payout-accounts/${id}/reject`, { reason }),
    // ---- reklama
    adStats: (id: string, days = 30) =>
      c.get<AdStats>(`/admin/ads/${id}/stats`, { query: { days } }),
    creatives: (id: string) => c.get<AdCreativeView[]>(`/admin/ads/${id}/creatives`),
    createCreative: (id: string, body: Partial<AdCreativeView>) =>
      c.post<AdCreativeView>(`/admin/ads/${id}/creatives`, body),
    updateCreative: (cid: string, body: Partial<AdCreativeView>) =>
      c.patch<AdCreativeView>(`/admin/ads/creatives/${cid}`, body),
    // ---- push
    pushPreview: (a: PushAudience) =>
      c.post<{
        audienceSize: number;
        tokens: number;
        telegram: number;
        byLocale: Record<string, number>;
        byPlatform: Record<string, number>;
      }>('/admin/push-campaigns/preview', a),
    createPush: (b: PushCompose) => c.post<PushCampaignDetail>('/admin/push-campaigns', b),
    getPush: (id: string) => c.get<PushCampaignDetail>(`/admin/push-campaigns/${id}`),
    /** Faqat qoralama (server boshqasini 409 CAMPAIGN_NOT_EDITABLE bilan rad etadi). */
    updatePush: (id: string, b: Partial<Omit<PushCompose, 'scheduledAt'>>) =>
      c.patch<PushCampaignDetail>(`/admin/push-campaigns/${id}`, b),
    schedulePush: (id: string, sendAt: string | null) =>
      c.post<PushCampaignDetail>(`/admin/push-campaigns/${id}/schedule`, { sendAt }),
    cancelPush: (id: string) =>
      c.post<PushCampaignDetail>(`/admin/push-campaigns/${id}/cancel`, {}),
    // ---- tizim
    retryJob: (id: string) =>
      c.post<{ retried: boolean }>(`/admin/failedJobs/${encodeURIComponent(id)}/retry`, {}),
    storage: () =>
      c.get<Array<{ bucket: string; bytes: number; objects: number; costUsd: number | null }>>(
        '/admin/storage',
      ),
    appVersions: () => c.get<AppVersionRow[]>('/admin/app-versions'),
    setAppVersion: (b: {
      platform: string;
      minSupported: string;
      latest: string;
      forceUpdate: boolean;
      storeUrl?: string | null;
    }) => c.put<AppVersionRow>('/admin/app-versions', b),
    createFlag: (b: {
      key: string;
      description: string;
      enabled: boolean;
      rolloutPercent: number;
      targeting: Record<string, unknown>;
    }) => c.post('/admin/flags', b),
    // ---- xavfsizlik
    ipStatus: () => c.get<IpStatus>('/admin/security/ip-allowlist/status'),
    requestIpChange: (op: 'add' | 'remove', cidr: string, label: string) =>
      op === 'add'
        ? c.post<ApprovalAck>('/admin/ipAllowlist', { op, cidr, label })
        : c.delete<ApprovalAck>(`/admin/ipAllowlist/${encodeURIComponent(cidr)}`),
    requestEnforcement: (enabled: boolean) =>
      c.post<ApprovalAck>('/admin/security/ip-allowlist/enforcement', { enabled }),
    createAdmin: (b: { email?: string; phone?: string; roleIds: string[]; reason?: string }) =>
      c.post<ApprovalAck>('/admin/admins', b),
    setAdminRoles: (id: string, roleIds: string[], reason: string) =>
      c.post<ApprovalAck>(`/admin/admins/${id}/roles`, { roleIds, reason }),
    /** SEC2-N12: super admin uchun 202 `ApprovalAck` (to'rt ko'z), oddiy xodim — darhol. */
    deactivateAdmin: (id: string) =>
      c.patch<ApprovalAck | { id: string; status: 'inactive' }>(`/admin/admins/${id}`, {
        status: 'inactive',
      }),
    createRole: (b: { name: string; description: string; permissions: string[] }) =>
      c.post('/admin/roles', b),
    updateRole: (id: string, b: { name?: string; description?: string; permissions?: string[] }) =>
      c.patch<ApprovalAck | Record<string, unknown>>(`/admin/roles/${id}`, b),
    deleteRole: (id: string) => c.delete<unknown>(`/admin/roles/${id}`),
    // ---- audit
    audit: (q: AuditQuery) =>
      c.get<
        Array<{
          id: string;
          at: string;
          actor: string;
          action: string;
          target: string;
          ip: string;
          details: string;
        }>
      >('/admin/audit', { query: { ...q } }),
    downloadAuditCsv: (q: AuditQuery) =>
      downloadFromApi('/admin/audit/export.csv', `zornavo-audit-${day(0)}.csv`, { ...q }),
  };
};

export type OpsApi = ReturnType<typeof real>;

const mockPayoutAccounts: PayoutAccountAdmin[] = [
  {
    id: '00000000-0000-4000-8000-00000000a001',
    holderType: 'artist',
    holderId: '00000000-0000-4000-8000-00000000b001',
    holderDisplayName: 'Shahzoda',
    accountHolderName: 'SHAHZODA M.',
    bankName: 'Ipoteka bank',
    type: 'bank_account',
    accountMasked: '2020 8000 •••• 0002',
    status: 'pending_verification',
    isDefault: true,
    createdAt: new Date(Date.now() - 2 * 86400_000).toISOString(),
    verifiedAt: null,
    verifiedById: null,
    rejectionReason: null,
  },
  {
    id: '00000000-0000-4000-8000-00000000a002',
    holderType: 'label',
    holderId: '00000000-0000-4000-8000-00000000b002',
    holderDisplayName: 'Tarona Records',
    accountHolderName: 'TARONA RECORDS MCHJ',
    bankName: 'Kapitalbank',
    type: 'bank_account',
    accountMasked: '2020 8000 •••• 0417',
    status: 'pending_verification',
    isDefault: true,
    createdAt: new Date(Date.now() - 86400_000).toISOString(),
    verifiedAt: null,
    verifiedById: null,
    rejectionReason: null,
  },
];
function decideMock(
  id: string,
  status: 'verified' | 'rejected',
  note?: string,
): PayoutAccountAdmin {
  const a = mockPayoutAccounts.find((x) => x.id === id);
  if (!a) throw new ApiRequestError(404, 'NOT_FOUND', 'mock');
  if (a.status !== 'pending_verification')
    throw new ApiRequestError(409, 'PAYOUT_ACCOUNT_NOT_PENDING', 'mock');
  Object.assign(a, {
    status,
    verifiedAt: new Date().toISOString(),
    verifiedById: 'me',
    rejectionReason: status === 'rejected' ? (note ?? null) : null,
  });
  return { ...a };
}

/** Mock dashboard `pending`: mock navbatlardagi haqiqiy elementlar soni. */
export async function mockPendingCounts(api: { list: (k: never) => Promise<unknown> }) {
  const list = async (k: string) =>
    ((await api.list(k as never).catch(() => [])) ?? []) as { status?: string }[];
  const [moderation, approvals, tickets, fraud] = await Promise.all([
    list('moderation'),
    list('approvals'),
    list('tickets'),
    list('fraud'),
  ]);
  const open = (rows: { status?: string }[], statuses: string[]) =>
    rows.filter((r) => !r.status || statuses.includes(r.status)).length;
  return {
    moderation: moderation.length,
    approvals: open(approvals, ['pending']),
    reports: 0,
    tickets: open(tickets, ['open', 'pending', 'new']),
    fraud: open(fraud, ['open', 'new', 'pending']),
    failedJobs: 0,
  };
}

/** Mock: demo uchun soddalashtirilgan, deterministik ma'lumotlar. */
const mock = (): OpsApi => {
  const api = getApi();
  const wait = <T>(v: T, ms = 250) => new Promise<T>((r) => setTimeout(() => r(v), ms));
  const series = Array.from({ length: 30 }, (_, i) => ({
    date: day(29 - i),
    dau: 41_000 + i * 620 + ((i * 37) % 9) * 300,
  }));
  return {
    dashboard: async () =>
      wait({
        kpis: {
          dau: 58_420,
          mau: 312_900,
          playsToday: 1_284_310,
          newUsersToday: 2_418,
          activeSubscriptions: 0,
          revenue30dMinor: '0',
        },
        // Mock navbatlardan hisoblanadi (menyu belgisi va karta bir xil son ko'rsatsin).
        pending: await mockPendingCounts(api),
        playsSeries: series
          .slice(-14)
          .map((s) => ({ date: s.date, plays: s.dau * 21, activeUsers: s.dau })),
        generatedAt: new Date().toISOString(),
      }),
    analytics: async (days) =>
      wait({
        realtime: 3_412,
        dau: series.slice(-days).map((s) => ({
          date: s.date,
          dau: s.dau,
          wau: Math.round(s.dau * 3.1),
          mau: Math.round(s.dau * 5.4),
        })),
        cohorts: Array.from({ length: 6 }, (_, c) => ({
          cohort: day((5 - c) * 7),
          size: 4_000 + c * 350,
          weeks: Array.from({ length: 6 - c }, (_, w) =>
            w === 0 ? 1 : Math.round(620 * Math.pow(0.86, w)) / 1000,
          ),
        })),
        funnel: [
          { step: 'signup', value: 18_400 },
          { step: 'firstPlay', value: 15_900 },
          { step: 'day7', value: 9_800 },
        ],
        topSearches: [
          'shahzoda',
          'ozoda',
          'jaloliddin ahmadaliyev',
          'yulduz usmonova',
          'konsta',
        ].map((query, i) => ({ query, count: 9_800 - i * 1_400 })),
        zeroSearches: ['lazgi remix 2027', 'tohir sodiqov'].map((query, i) => ({
          query,
          count: 410 - i * 90,
        })),
        regions: ['Toshkent', 'Samarqand', 'Farg‘ona', 'Andijon', 'Namangan', 'Buxoro'].map(
          (name, i) => ({ name, users: 120_000 - i * 17_000 }),
        ),
        platforms: [
          { label: 'android', value: 61 },
          { label: 'ios', value: 22 },
          { label: 'web', value: 17 },
        ],
        generatedAt: new Date().toISOString(),
      }),
    financeOverview: async (days) => {
      const tx = await api.list('transactions');
      const ok = tx.filter((x) => x.status === 'succeeded');
      const sum = ok.reduce((s, x) => s + x.amountUzs * 100, 0);
      return wait({
        currency: 'UZS',
        days,
        revenueMinor: String(sum),
        refundsMinor: '0',
        feesMinor: '0',
        mrrMinor: String(Math.round(sum / 3)),
        arpuMinor: '3120000',
        activeSubscriptions: ok.length,
        newSubscriptions: ok.length,
        canceledSubscriptions: 0,
        churnRate: 0,
        failedPaymentRate: 0,
        allFree: true,
        series: Array.from({ length: Math.min(days, 30) }, (_, i) => ({
          date: day(Math.min(days, 30) - 1 - i),
          revenueMinor: String(Math.round(sum / 30)),
          payments: 3,
        })),
        byProvider: ['click', 'payme', 'uzum', 'card'].map((p) => ({
          provider: p,
          revenueMinor: String(
            ok.filter((x) => x.provider === p).reduce((s, x) => s + x.amountUzs * 100, 0),
          ),
          payments: ok.filter((x) => x.provider === p).length,
          failed: 0,
        })),
        byPlan: [{ plan: 'individual', active: ok.length, mrrMinor: String(sum) }],
      } satisfies FinanceOverview);
    },
    refund: async (paymentId, body) => {
      await api.action('payments.refund', { target: paymentId, ...body });
      return {
        refundId: `rf_${Date.now()}`,
        status: 'succeeded',
        amountMinor: body.amountMinor ?? '0',
      };
    },
    requestAllFree: async (enabled) => {
      await api.requestApproval('settings.update', `all_free_mode → ${enabled}`, {
        key: 'all_free_mode',
        value: enabled,
      });
      return mockAck('settings.update');
    },
    openPeriod: async () => {
      throw new ApiRequestError(501, 'MOCK', 'mock');
    },
    period: async () => {
      throw new ApiRequestError(501, 'MOCK', 'mock');
    },
    syncRevenue: async () => {
      throw new ApiRequestError(501, 'MOCK', 'mock');
    },
    runCalculation: async () => {
      throw new ApiRequestError(501, 'MOCK', 'mock');
    },
    run: async () => {
      throw new ApiRequestError(501, 'MOCK', 'mock');
    },
    verifyRun: async (runId) =>
      wait({ runId, storedHash: '', currentHash: '', inputsMatch: true, resultMatch: true }),
    requestRunApproval: async () => {
      throw new ApiRequestError(501, 'MOCK', 'mock');
    },
    closePeriod: async () => {
      throw new ApiRequestError(501, 'MOCK', 'mock');
    },
    balances: async () =>
      wait(
        (await api.list('payees')).map((p, i) => ({
          holderType: 'artist' as const,
          holderId: `h${i}`,
          holderName: p.name,
          availableMinor: String(p.amountUzs * 100),
          heldMinor: '0',
          inFlightMinor: '0',
        })),
      ),
    requestPayoutExport: async () => {
      const r = await api.requestApproval('payouts.export', 'payouts');
      return { id: r.id };
    },
    payoutBatches: async () => wait([]),
    payoutBatch: async () => {
      throw new ApiRequestError(404, 'NOT_FOUND', 'mock');
    },
    downloadPayoutCsv: async () => undefined,
    markPaid: async () => wait({ paid: 0 }),
    payoutAccounts: async (status = 'pending_verification') =>
      wait(mockPayoutAccounts.filter((a) => status === 'all' || a.status === status)),
    payoutAccountDetails: async (id) =>
      wait({
        id,
        accountNumber: '20208000900100000002',
        cardNumber: null,
        mfo: '00873',
        stir: '301234567',
        bankName: 'Ipoteka bank',
      }),
    verifyPayoutAccount: async (id) => wait(decideMock(id, 'verified')),
    rejectPayoutAccount: async (id, note) => wait(decideMock(id, 'rejected', note)),
    adStats: async (id) => {
      const ad = (await api.list('ads')).find((a) => a.id === id);
      const s = ad?.stats ?? { impressions: 0, clicks: 0, completed: 0 };
      const skipped = Math.round(s.impressions * 0.22);
      const crs = mockCreatives(id);
      const byCreative = crs.map((c, i) => {
        const share = i === 0 ? 0.6 : 0.4 / Math.max(1, crs.length - 1);
        const imp = Math.round(s.impressions * share);
        return {
          creativeId: c.id,
          name: c.name,
          format: c.format,
          impressions: imp,
          clicks: Math.round(s.clicks * share),
          completed: Math.round(imp * 0.7),
          skipped: Math.round(imp * 0.22),
        };
      });
      return wait({
        campaignId: id,
        ...s,
        skipped,
        completionRate: s.impressions ? s.completed / s.impressions : 0,
        uniqueUsers: Math.round(s.impressions * 0.4),
        ctr: s.impressions ? s.clicks / s.impressions : 0,
        series: series.slice(-14).map((x, i) => ({
          date: x.date,
          impressions: Math.round(s.impressions / 14) + i * 10,
          clicks: Math.round(s.clicks / 14),
        })),
        byCreative,
      });
    },
    creatives: async (id) => wait(mockCreatives(id)),
    createCreative: async (id, body) => {
      const row: AdCreativeView = {
        id: `cr_${Date.now()}`,
        campaignId: id,
        name: body.name ?? '',
        format: body.format ?? 'banner',
        placements: body.placements ?? [],
        status: body.status ?? 'draft',
        title: null,
        body: null,
        clickUrl: body.clickUrl ?? null,
        assetId: body.assetId ?? null,
        durationMs: body.durationMs ?? null,
        skippableAfterMs: body.skippableAfterMs ?? null,
        locale: null,
        weight: 1,
        assetStatus: body.assetId ? (body.format === 'video' ? 'processing' : 'ready') : null,
        assetError: null,
      };
      mockCreatives(id).push(row);
      return wait(row);
    },
    updateCreative: async (cid, body) => {
      const row = [...creativeStore.values()].flat().find((c) => c.id === cid);
      if (
        row &&
        body.status === 'approved' &&
        row.format === 'video' &&
        row.assetStatus !== 'ready'
      )
        throw new ApiRequestError(409, 'CREATIVE_VIDEO_NOT_READY', 'mock');
      if (row) Object.assign(row, body);
      return wait(
        row ?? {
          id: cid,
          campaignId: '',
          name: '',
          format: 'banner',
          placements: [],
          status: 'draft',
          title: null,
          body: null,
          clickUrl: null,
          assetId: null,
          durationMs: null,
          skippableAfterMs: null,
          locale: null,
          weight: 1,
          ...body,
        },
      );
    },
    pushPreview: async (a) =>
      wait({
        audienceSize: a.segment === 'all' ? 284_000 : 96_000,
        tokens: a.segment === 'all' ? 301_200 : 99_400,
        telegram: a.segment === 'all' ? 41_000 : 12_300,
        byLocale: { 'uz-Latn': 190_000, ru: 70_000, 'uz-Cyrl': 18_000, en: 6_000 },
        byPlatform: { android: 210_000, ios: 74_000, web: 17_200 },
      }),
    createPush: async (b) => {
      const id = `pc_${Date.now()}`;
      await api.create('pushCampaigns', {
        id,
        title: b.title['uz-Latn'] ?? b.name,
        body: b.body['uz-Latn'] ?? '',
        segment: b.audience.segment,
        status: 'draft',
        sendAt: b.scheduledAt ?? new Date().toISOString(),
        reach: 0,
        opened: 0,
      });
      const { scheduledAt: _s, ...rest } = b;
      pushStore.set(id, rest);
      return pushDetail(api, id);
    },
    getPush: (id) => pushDetail(api, id),
    updatePush: async (id, b) => {
      const cur = await pushDetail(api, id);
      if (cur.status !== 'draft') throw new ApiRequestError(409, 'CAMPAIGN_NOT_EDITABLE', 'mock');
      pushStore.set(id, { ...(pushStore.get(id) ?? cur), ...b } as PushCompose);
      await api.update('pushCampaigns', id, {
        ...(b.title ? { title: b.title['uz-Latn'] ?? '' } : {}),
        ...(b.body ? { body: b.body['uz-Latn'] ?? '' } : {}),
        ...(b.audience ? { segment: b.audience.segment } : {}),
      });
      return pushDetail(api, id);
    },
    schedulePush: async (id, sendAt) => {
      await api.update('pushCampaigns', id, {
        status: 'scheduled',
        sendAt: sendAt ?? new Date().toISOString(),
      });
      return pushDetail(api, id);
    },
    cancelPush: async (id) => {
      await api.update('pushCampaigns', id, { status: 'draft' });
      return pushDetail(api, id);
    },
    retryJob: async (id) => {
      await api.action('jobs.retry', { target: id });
      return { retried: true };
    },
    storage: async () =>
      wait([
        { bucket: 'zornavo-originals', bytes: 2.84e12, objects: 412_000, costUsd: null },
        { bucket: 'zornavo-media', bytes: 1.92e12, objects: 8_400_000, costUsd: null },
        { bucket: 'zornavo-uploads', bytes: 0.11e12, objects: 9_100, costUsd: null },
      ]),
    appVersions: async () =>
      wait([
        {
          platform: 'android',
          minSupported: '1.2.0',
          latest: '1.4.2',
          forceUpdate: false,
          storeUrl: null,
          updatedAt: new Date().toISOString(),
        },
        {
          platform: 'ios',
          minSupported: '1.2.0',
          latest: '1.4.1',
          forceUpdate: false,
          storeUrl: null,
          updatedAt: new Date().toISOString(),
        },
      ]),
    setAppVersion: async (b) =>
      wait({ ...b, storeUrl: b.storeUrl ?? null, updatedAt: new Date().toISOString() }),
    createFlag: async (b) =>
      api.create('flags', {
        ...b,
        targeting: { platforms: [], locales: [], plans: [] },
        updatedAt: new Date().toISOString(),
      }),
    ipStatus: async () =>
      wait({
        enabled: false,
        enforced: false,
        entries: (await api.list('ipAllowlist')).length,
        yourIp: '127.0.0.1',
        yourIpAllowed: true,
      }),
    requestIpChange: async (op, cidr, label) => {
      await api.requestApproval('ip_allowlist.update', `${op === 'add' ? '+' : '−'} ${cidr}`, {
        op,
        cidr,
        label,
      });
      return mockAck('ip_allowlist.update');
    },
    requestEnforcement: async (enabled) => {
      await api.requestApproval('settings.update', `admin_ip_allowlist_enabled → ${enabled}`, {
        enabled,
      });
      return mockAck('settings.update');
    },
    createAdmin: async (b) => {
      await api.requestApproval(
        'admins.create',
        `${b.email ?? b.phone} → ${b.roleIds.join(', ')}`,
        b,
      );
      return mockAck('admins.create');
    },
    setAdminRoles: async (id, roleIds, reason) => {
      await api.requestApproval('roles.grant', `${id} → ${roleIds.join(', ')}`, {
        id,
        roleIds,
        reason,
      });
      return mockAck('roles.grant');
    },
    deactivateAdmin: async (id) => {
      await api.update('admins', id, { status: 'inactive' });
      return { id, status: 'inactive' as const };
    },
    createRole: async (b) =>
      api.create('roles', {
        id: `role_${Date.now()}`,
        builtin: false,
        memberCount: 0,
        ...b,
        permissions: b.permissions as never,
      }),
    updateRole: async (id, b) => {
      // API kabi: nom/tavsif darhol, ruxsatlar — to'rt ko'z tasdig'i orqali.
      if (!b.permissions)
        return {
          ...(await api.update('roles', id, {
            ...(b.name !== undefined ? { name: b.name } : {}),
            ...(b.description !== undefined ? { description: b.description } : {}),
          })),
        };
      await api.requestApproval('roles.grant', id, b);
      return mockAck('roles.grant');
    },
    deleteRole: async (id) => {
      const inUse = (await api.list('admins')).some((a) => a.roleIds.includes(id));
      if (inUse) throw new ApiRequestError(409, 'ROLE_IN_USE', 'mock');
      return api.remove('roles', id);
    },
    audit: async (q) => {
      const rows = await api.list('audit');
      const needle = (q.q ?? '').toLowerCase();
      return rows.filter(
        (r) =>
          (!q.action || r.action.startsWith(q.action)) &&
          (!needle || `${r.action} ${r.target} ${r.actor}`.toLowerCase().includes(needle)),
      );
    },
    downloadAuditCsv: async () => undefined,
  };
};

let instance: OpsApi | null = null;
export function opsApi(): OpsApi {
  instance ??= isMockMode() ? mock() : real();
  return instance;
}

/** Tiyin (minor) satr → so'm (UI formatlash uchun). */
export const minorToUzs = (minor: string | number | null | undefined): number =>
  Number(minor ?? 0) / 100;

/** Mock kreativlar (kampaniya bo'yicha xotirada): video kreativlar transkod holatlari bilan (W34 namoyish). */
const creativeStore = new Map<string, AdCreativeView[]>();
function mockCreatives(campaignId: string): AdCreativeView[] {
  let rows = creativeStore.get(campaignId);
  if (!rows) {
    const base = { campaignId, title: null, body: null, locale: null, weight: 1 } as const;
    rows = [
      {
        ...base,
        id: `${campaignId}_v1`,
        name: 'Pre-roll 15s',
        format: 'video',
        placements: ['video_preroll'],
        status: 'approved',
        clickUrl: 'https://example.uz/aksiya',
        assetId: '00000000-0000-4000-9000-0000000000a1',
        durationMs: 15_000,
        skippableAfterMs: 5_000,
        assetStatus: 'ready',
        assetError: null,
      },
      {
        ...base,
        id: `${campaignId}_v2`,
        name: 'Pre-roll 30s (yangi)',
        format: 'video',
        placements: ['video_preroll'],
        status: 'in_review',
        clickUrl: 'https://example.uz',
        assetId: '00000000-0000-4000-9000-0000000000a2',
        durationMs: null,
        skippableAfterMs: null,
        assetStatus: 'processing',
        assetError: null,
      },
      {
        ...base,
        id: `${campaignId}_v3`,
        name: 'Pre-roll 3 daqiqa',
        format: 'video',
        placements: ['video_preroll'],
        status: 'in_review',
        clickUrl: null,
        assetId: '00000000-0000-4000-9000-0000000000a3',
        durationMs: null,
        skippableAfterMs: null,
        assetStatus: 'failed',
        assetError: 'AD_VIDEO_TOO_LONG',
      },
      {
        ...base,
        id: `${campaignId}_a1`,
        name: 'Audio 20s',
        format: 'audio',
        placements: ['between_tracks'],
        status: 'approved',
        clickUrl: null,
        assetId: '00000000-0000-4000-9000-0000000000a4',
        durationMs: 20_000,
        skippableAfterMs: null,
        assetStatus: 'ready',
        assetError: null,
      },
    ];
    creativeStore.set(campaignId, rows);
  }
  return rows;
}
