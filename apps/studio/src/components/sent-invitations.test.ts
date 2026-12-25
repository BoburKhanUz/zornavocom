import { describe, expect, it, vi } from 'vitest';
import { invalidateLabelInvites, labelInviteQueryKeys } from './sent-invitations';

describe('leybl takliflari: yuborilgandan keyin roʻyxatlar yangilanadi', () => {
  it('artist taklifi — "Yuborilgan takliflar" va roster; xodim — takliflar va jamoa', () => {
    expect(labelInviteQueryKeys('artist')).toEqual([['sent-invitations'], ['roster']]);
    expect(labelInviteQueryKeys('member')).toEqual([['sent-invitations'], ['team']]);
    const qc = { invalidateQueries: vi.fn(async () => undefined) };
    invalidateLabelInvites(qc, 'member');
    expect(
      qc.invalidateQueries.mock.calls.map(
        (c) => (c as unknown as [{ queryKey: string[] }])[0].queryKey,
      ),
    ).toEqual([['sent-invitations'], ['team']]);
  });

  it('mock API: telefon/havola orqali artist va xodim taklifi kutilayotganlar roʻyxatiga tushadi', async () => {
    const { mockApi } = await import('@/lib/mock-api');
    const api = mockApi();
    const before = (await api.sentInvitations()).filter((i) => i.status === 'pending');
    await api.inviteArtist('+998901234500', {
      canUpload: true,
      canEditProfile: true,
      canViewRevenue: false,
    });
    await api.inviteArtist(undefined, {
      canUpload: true,
      canEditProfile: false,
      canViewRevenue: false,
    });
    await api.inviteMember('+998907654321', 'manager');
    const after = (await api.sentInvitations()).filter((i) => i.status === 'pending');
    expect(after.length - before.length).toBe(3);
    expect(after.filter((i) => i.type === 'artist').map((i) => i.phone)).toContain('+998901234500');
    expect(after.find((i) => i.type === 'member' && i.phone === '+998907654321')?.role).toBe(
      'manager',
    );
  }, 30_000);
});
