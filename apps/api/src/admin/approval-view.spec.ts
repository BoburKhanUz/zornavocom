import type { ApprovalRequest } from '@prisma/client';
import { approvalView } from './approval-view';
import { userLabel } from './approval.service';

const base: ApprovalRequest = {
  id: 'a1',
  actionType: 'integrations.update',
  entityType: 'integration',
  entityId: 'payments.payme',
  payload: {
    integration: 'payments.payme',
    changedFields: ['key'],
    clearedFields: [],
    valuesEnc: 'v1:aaa:bbb:ccc',
  },
  status: 'pending',
  requestedById: 'u1',
  requestReason: null,
  approvedById: null,
  decidedAt: null,
  decisionNote: null,
  executedAt: null,
  executionError: null,
  expiresAt: null,
  bootstrap: false,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

describe('approvalView', () => {
  it('integrations.update: shifrlangan qiymatlar klientga chiqmaydi', () => {
    const v = approvalView(base);
    expect(v.payload).toEqual({
      integration: 'payments.payme',
      changedFields: ['key'],
      clearedFields: [],
    });
    expect(JSON.stringify(v)).not.toContain('valuesEnc');
    expect(v.summary).toBe('Integratsiya: payments.payme');
  });

  it("boshqa amallar payload'i o'zgarmaydi", () => {
    const v = approvalView({
      ...base,
      actionType: 'settings.update',
      entityId: 'skip_limit',
      payload: { value: 6 },
    });
    expect(v.payload).toEqual({ value: 6 });
    expect(v.summary).toBe('Sozlama: skip_limit');
  });
});

describe('userLabel (I-6)', () => {
  it("xom UUID o'rniga ism va aloqa", () => {
    expect(
      userLabel({ displayName: 'Dilnoza', email: 'd@zornavo.uz', phone: '+998901112233' }),
    ).toBe('Dilnoza · d@zornavo.uz');
    expect(userLabel({ displayName: 'Bobur', email: null, phone: '+998901112233' })).toBe(
      'Bobur · +998901112233',
    );
    expect(userLabel({ displayName: 'Ali', email: null, phone: null, username: 'ali' })).toBe(
      'Ali · @ali',
    );
    expect(userLabel({ displayName: 'Ali', email: null, phone: null })).toBe('Ali');
  });
});
