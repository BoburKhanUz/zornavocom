import { describe, expect, it } from 'vitest';
import { payoutRequestActions } from './api-ext/payout-requests';
import { SECTION_PERMISSION, sectionForPath } from './permissions';

const base = {
  status: 'pending' as const,
  pendingApproval: null,
  account: {
    id: 'a',
    type: 'bank_account' as const,
    accountMasked: '2020 •••• 0300',
    accountHolderName: 'X',
    bankName: null,
    status: 'verified' as const,
    current: true,
  },
};

describe("I-1: pul yechish so'rovi amallari", () => {
  it("kutilayotgan so'rov: tasdiq so'rovi yaratish va rad etish", () => {
    expect(payoutRequestActions(base, 'me')).toEqual(['approve', 'reject']);
  });
  it("boshqa admin yaratgan tasdiq so'rovi — tasdiqlash; o'zimniki — kutish (to'rt ko'z)", () => {
    const pa = {
      id: 'apr',
      requestedBy: 'other',
      requestedByName: 'B',
      requestedAt: '2026-12-23T00:00:00Z',
    };
    expect(payoutRequestActions({ ...base, pendingApproval: pa }, 'me')).toEqual([
      'confirm',
      'reject',
    ]);
    expect(
      payoutRequestActions({ ...base, pendingApproval: { ...pa, requestedBy: 'me' } }, 'me'),
    ).toEqual(['awaitingOther', 'reject']);
  });
  it('rekvizit tasdiqlanmagan yoki almashtirilgan — faqat rad etish', () => {
    expect(
      payoutRequestActions({ ...base, account: { ...base.account, current: false } }, 'me'),
    ).toEqual(['reject']);
    expect(
      payoutRequestActions(
        { ...base, account: { ...base.account, status: 'pending_verification' } },
        'me',
      ),
    ).toEqual(['reject']);
  });
  it("to'lanmoqda: to'landi yoki xato; yakuniy holatlarda amal yo'q", () => {
    expect(payoutRequestActions({ ...base, status: 'processing' }, 'me')).toEqual([
      'markPaid',
      'markFailed',
    ]);
    for (const status of ['paid', 'rejected', 'failed', 'canceled'] as const)
      expect(payoutRequestActions({ ...base, status }, 'me')).toEqual([]);
  });
  it("bo'lim payouts.execute ruxsati bilan ochiladi", () => {
    expect(sectionForPath('/payout-requests')).toBe('payoutRequests');
    expect(SECTION_PERMISSION.payoutRequests).toBe('payouts.execute');
  });
});
