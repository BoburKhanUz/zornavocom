/**
 * I-1: "Pul yechish so'rovlari" API qatlami (docs/PAYOUTS.md). Real rejim — `adminHttp()` (STEP_UP_REQUIRED
 * avtomatik qayta tasdiqlanadi); mock rejim — xotiradagi namuna navbat (sahifani API'siz ko'rish/skrinshot uchun).
 * I-2: yagona super admin bootstrap holati (`GET /admin/approval-requests/bootstrap`).
 */
import type {
  AdminPayoutRequest,
  AdminPayoutRequestDetail,
  PayoutRequestFilter,
} from '@zornavo/shared';
import { ApiRequestError } from '@zornavo/panel-ui';
import { adminHttp, isMockMode } from '../api';
import type { ApprovalAck } from './ops';

export interface BootstrapStatus {
  active: boolean;
  actions: string[];
  eligibleApprovers: Record<string, number>;
}

export interface PayoutRequestsApi {
  list(status: PayoutRequestFilter): Promise<AdminPayoutRequest[]>;
  detail(id: string): Promise<AdminPayoutRequestDetail>;
  approve(id: string, note?: string): Promise<ApprovalAck>;
  /** Boshqa admin yaratgan `payouts.request` tasdiq so'rovini tasdiqlash. */
  confirm(approvalId: string): Promise<{ status: string }>;
  markPaid(id: string, externalRef: string): Promise<AdminPayoutRequestDetail>;
  markFailed(id: string, reason: string): Promise<AdminPayoutRequestDetail>;
  reject(id: string, reason: string): Promise<AdminPayoutRequestDetail>;
  bootstrap(): Promise<BootstrapStatus>;
}

export type PayoutRequestAction =
  'approve' | 'confirm' | 'awaitingOther' | 'reject' | 'markPaid' | 'markFailed';

/**
 * UI'da ko'rsatiladigan amallar (API baribir tekshiradi): kutilayotgan so'rov — tasdiq so'rovi yaratish yoki boshqa
 * admin yaratganini tasdiqlash (o'zinikini emas) va rad etish; to'lanmoqda — "to'landi" yoki "xato".
 */
export function payoutRequestActions(
  r: Pick<AdminPayoutRequest, 'status' | 'pendingApproval' | 'account'>,
  meId: string,
): PayoutRequestAction[] {
  if (r.status === 'pending' || r.status === 'approved') {
    const usable = r.account.status === 'verified' && r.account.current;
    const first: PayoutRequestAction[] = !r.pendingApproval
      ? usable
        ? ['approve']
        : []
      : r.pendingApproval.requestedBy === meId
        ? ['awaitingOther']
        : ['confirm'];
    return [...first, 'reject'];
  }
  if (r.status === 'processing') return ['markPaid', 'markFailed'];
  return [];
}

const real = (): PayoutRequestsApi => {
  const c = adminHttp();
  return {
    list: (status) =>
      c.get<AdminPayoutRequest[]>('/admin/payout-requests', { query: { status, limit: 100 } }),
    detail: (id) => c.get<AdminPayoutRequestDetail>(`/admin/payout-requests/${id}`),
    approve: (id, note) =>
      c.post<ApprovalAck>(`/admin/payout-requests/${id}/approve`, { note: note || undefined }),
    confirm: (approvalId) =>
      c.post<{ status: string }>(`/admin/approval-requests/${approvalId}/approve`, {}),
    markPaid: (id, externalRef) =>
      c.post<AdminPayoutRequestDetail>(`/admin/payout-requests/${id}/mark-paid`, { externalRef }),
    markFailed: (id, reason) =>
      c.post<AdminPayoutRequestDetail>(`/admin/payout-requests/${id}/mark-failed`, { reason }),
    reject: (id, reason) =>
      c.post<AdminPayoutRequestDetail>(`/admin/payout-requests/${id}/reject`, { reason }),
    bootstrap: () => c.get<BootstrapStatus>('/admin/approval-requests/bootstrap'),
  };
};

// ---------------------------------------------------------------- mock

const MOCK_ME = 'mock-admin';
const MOCK_OTHER = '00000000-0000-4000-8000-0000000000c2';
const day = (n: number) => new Date(Date.now() - n * 86400_000).toISOString();
const acc = (
  id: string,
  mask: string,
  name: string,
  bank: string,
): AdminPayoutRequest['account'] => ({
  id,
  type: 'bank_account',
  accountMasked: mask,
  accountHolderName: name,
  bankName: bank,
  status: 'verified',
  current: true,
});
const mockRows: AdminPayoutRequest[] = [
  {
    id: '00000000-0000-4000-8000-0000000d0001',
    holderType: 'artist',
    holderId: '00000000-0000-4000-8000-00000000b001',
    holderName: 'Acc Sado',
    amountMinor: '50000000',
    currency: 'UZS',
    status: 'pending',
    createdAt: day(1),
    requestedBy: { id: '00000000-0000-4000-8000-0000000000e1', displayName: 'Sardor Aliyev' },
    account: acc(
      '00000000-0000-4000-8000-00000000a011',
      '2020 •••• 0300',
      'ALIYEV SARDOR',
      'Kapitalbank',
    ),
    reviewedAt: null,
    reviewedBy: null,
    rejectionReason: null,
    payout: null,
    pendingApproval: null,
  },
  {
    id: '00000000-0000-4000-8000-0000000d0002',
    holderType: 'label',
    holderId: '00000000-0000-4000-8000-00000000b002',
    holderName: 'Tarona Records',
    amountMinor: '120000000',
    currency: 'UZS',
    status: 'pending',
    createdAt: day(2),
    requestedBy: { id: '00000000-0000-4000-8000-0000000000e2', displayName: 'Malika Yusupova' },
    account: acc(
      '00000000-0000-4000-8000-00000000a012',
      '2020 •••• 0417',
      'TARONA RECORDS MCHJ',
      'Ipoteka bank',
    ),
    reviewedAt: null,
    reviewedBy: null,
    rejectionReason: null,
    payout: null,
    pendingApproval: {
      id: '00000000-0000-4000-8000-0000000f0002',
      requestedBy: MOCK_OTHER,
      requestedByName: 'Moliya admini',
      requestedAt: day(1),
    },
  },
  {
    id: '00000000-0000-4000-8000-0000000d0003',
    holderType: 'artist',
    holderId: '00000000-0000-4000-8000-00000000b003',
    holderName: 'Shahzoda',
    amountMinor: '30000000',
    currency: 'UZS',
    status: 'processing',
    createdAt: day(4),
    requestedBy: { id: '00000000-0000-4000-8000-0000000000e3', displayName: 'Shahzoda M.' },
    account: acc(
      '00000000-0000-4000-8000-00000000a013',
      '8600 •••• 0003',
      'SHAHZODA M.',
      'Xalq banki',
    ),
    reviewedAt: day(3),
    reviewedBy: { id: MOCK_OTHER, displayName: 'Moliya admini' },
    rejectionReason: null,
    payout: {
      id: '00000000-0000-4000-8000-000000000003',
      status: 'processing',
      amountMinor: '30000000',
      externalRef: null,
      failureReason: null,
      paidAt: null,
      createdAt: day(3),
    },
    pendingApproval: null,
  },
];

function mockApi(): PayoutRequestsApi {
  const find = (id: string) => {
    const r = mockRows.find((x) => x.id === id);
    if (!r) throw new ApiRequestError(404, 'NOT_FOUND', 'mock');
    return r;
  };
  const detail = (id: string): AdminPayoutRequestDetail => {
    const r = find(id);
    return {
      ...r,
      balance: {
        availableMinor: '20479700',
        heldMinor: '0',
        inFlightMinor: '0',
        openRequestsMinor: r.status === 'paid' || r.status === 'rejected' ? '0' : r.amountMinor,
      },
      history: [
        {
          kind: 'payout',
          id: '00000000-0000-4000-8000-0000000a0101',
          amountMinor: '20479700',
          status: 'paid',
          createdAt: day(20),
          externalRef: 'BATCH-2026-11',
        },
        {
          kind: 'request',
          id: '00000000-0000-4000-8000-0000000a0102',
          amountMinor: '15000000',
          status: 'rejected',
          createdAt: day(40),
          externalRef: null,
        },
      ],
    };
  };
  const wait = <T>(v: T) => new Promise<T>((res) => setTimeout(() => res(v), 120));
  return {
    list: async (status) =>
      wait(
        mockRows.filter(
          (r) =>
            status === 'all' ||
            (status === 'open'
              ? ['pending', 'approved', 'processing'].includes(r.status)
              : r.status === status),
        ),
      ),
    detail: async (id) => wait(detail(id)),
    approve: async (id) => {
      const r = find(id);
      r.pendingApproval = {
        id: `apr_${Date.now()}`,
        requestedBy: MOCK_ME,
        requestedByName: 'Siz',
        requestedAt: new Date().toISOString(),
      };
      return wait({
        approvalRequired: true,
        approvalRequest: { id: r.pendingApproval.id, action: 'payouts.request', status: 'pending' },
      } as ApprovalAck);
    },
    confirm: async (approvalId) => {
      const r = mockRows.find((x) => x.pendingApproval?.id === approvalId);
      if (r)
        Object.assign(r, {
          status: 'processing',
          pendingApproval: null,
          reviewedAt: new Date().toISOString(),
          reviewedBy: { id: MOCK_ME, displayName: 'Siz' },
          payout: {
            id: '00000000-0000-4000-8000-0000000b0001',
            status: 'processing',
            amountMinor: r.amountMinor,
            externalRef: null,
            failureReason: null,
            paidAt: null,
            createdAt: new Date().toISOString(),
          },
        });
      return wait({ status: 'executed' });
    },
    markPaid: async (id, externalRef) => {
      const r = find(id);
      Object.assign(r, {
        status: 'paid',
        payout: r.payout && {
          ...r.payout,
          status: 'paid',
          externalRef,
          paidAt: new Date().toISOString(),
        },
      });
      return wait(detail(id));
    },
    markFailed: async (id, reason) => {
      const r = find(id);
      Object.assign(r, {
        status: 'failed',
        rejectionReason: reason,
        payout: r.payout && { ...r.payout, status: 'failed', failureReason: reason },
      });
      return wait(detail(id));
    },
    reject: async (id, reason) => {
      const r = find(id);
      Object.assign(r, {
        status: 'rejected',
        rejectionReason: reason,
        pendingApproval: null,
        reviewedAt: new Date().toISOString(),
        reviewedBy: { id: MOCK_ME, displayName: 'Siz' },
      });
      return wait(detail(id));
    },
    // Mock: `zn_mock_bootstrap=1` cookie — yagona super admin holati (birinchi deploy namoyishi).
    bootstrap: async () =>
      wait(
        typeof document !== 'undefined' && document.cookie.includes('zn_mock_bootstrap=1')
          ? {
              active: true,
              actions: ['admins.create', 'roles.grant', 'settings.update'],
              eligibleApprovers: { 'admins.create': 1, 'roles.grant': 1, 'settings.update': 1 },
            }
          : {
              active: false,
              actions: [],
              eligibleApprovers: { 'admins.create': 2, 'roles.grant': 2, 'settings.update': 2 },
            },
      ),
  };
}

let mockSingleton: PayoutRequestsApi | null = null;
export function payoutRequestsApi(): PayoutRequestsApi {
  if (isMockMode()) return (mockSingleton ??= mockApi());
  return real();
}
