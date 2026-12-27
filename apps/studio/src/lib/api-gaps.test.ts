import { describe, expect, it } from 'vitest';
import type { Balance, LabelProfile } from '@zornavo/shared';
import {
  parseInviteToken,
  payoutBlock,
  tokenInviteText,
  percentToBps,
  platformFreeModeOf,
  releaseActions,
} from './api-gaps';
import { releaseToDraft } from './api';
import { mockGapsApi } from './mock-api-gaps';
import { mid } from './mock-data';
import { parseTerritories } from '@/components/release-detail';
import { labelProfilePatch } from '@/components/label-profile';
import { applicationNeedsOnboarding, isRolelessPath } from '@/components/session';
import { stateFromRelease } from '@/components/release-wizard';

const bal = (availableUzs: number, minPayoutUzs = 100_000): Balance => ({
  availableUzs,
  heldUzs: 0,
  pendingPayoutUzs: 0,
  minPayoutUzs,
  currency: 'UZS',
});

describe('parseInviteToken', () => {
  it('URL-safe 20..200 belgili tokenni qabul qiladi', () => {
    expect(parseInviteToken('  abcdEFGH1234_-xyzABCD  ')).toBe('abcdEFGH1234_-xyzABCD');
  });
  it("qisqa, bo'sh yoki boshqa belgili tokenni rad etadi", () => {
    expect(parseInviteToken(null)).toBeNull();
    expect(parseInviteToken('short')).toBeNull();
    expect(parseInviteToken('abcdEFGH1234<script>xx')).toBeNull();
    expect(parseInviteToken('a'.repeat(201))).toBeNull();
  });
});

describe('platformFreeModeOf', () => {
  it('"Platforma hozircha bepul" faqat all_free_mode=true bo\'lganda', () => {
    expect(platformFreeModeOf({ all_free_mode: true, min_play_seconds: 30 })).toBe(true);
    expect(platformFreeModeOf({ all_free_mode: false })).toBe(false);
    expect(platformFreeModeOf({})).toBe(false);
    expect(platformFreeModeOf(null)).toBe(false);
    expect(platformFreeModeOf({ all_free_mode: 'true' })).toBe(false);
  });
});

describe('percentToBps', () => {
  it('foizlarni bps ga aylantiradi, yaxlitlash qoldig‘ini oxirgisiga qo‘shadi', () => {
    expect(percentToBps([70, 30])).toEqual([7000, 3000]);
    expect(percentToBps([33.33, 33.33, 33.33])).toEqual([3333, 3333, 3334]);
  });
  it('katta farqni yashirmaydi (API rad etadi)', () => {
    expect(percentToBps([50, 30]).reduce((a, b) => a + b, 0)).toBe(8000);
  });
});

describe('payoutBlock', () => {
  it('ruxsat, rekvizit va minimal summani tartib bilan tekshiradi', () => {
    expect(payoutBlock({ canRequest: false, balance: bal(1e6), accountStatus: 'verified' })).toBe(
      'noPermission',
    );
    expect(payoutBlock({ canRequest: true, balance: bal(1e6), accountStatus: null })).toBe(
      'noAccount',
    );
    expect(payoutBlock({ canRequest: true, balance: bal(1e6), accountStatus: 'disabled' })).toBe(
      'noAccount',
    );
    expect(
      payoutBlock({ canRequest: true, balance: bal(1e6), accountStatus: 'pending_verification' }),
    ).toBe('accountPending');
    expect(payoutBlock({ canRequest: true, balance: bal(1e6), accountStatus: 'rejected' })).toBe(
      'accountRejected',
    );
    expect(payoutBlock({ canRequest: true, balance: bal(99_999), accountStatus: 'verified' })).toBe(
      'belowMinimum',
    );
    expect(payoutBlock({ canRequest: true, balance: undefined, accountStatus: 'verified' })).toBe(
      'belowMinimum',
    );
    expect(
      payoutBlock({ canRequest: true, balance: bal(100_000), accountStatus: 'verified' }),
    ).toBeNull();
  });
});

describe('releaseActions', () => {
  const base = { editable: false, pendingRevision: null, takedownRequested: false } as const;
  it('qoralama/rad etilgan — tahrirlash; rad etilgan — qayta yuborish', () => {
    expect(releaseActions({ ...base, status: 'draft', editable: true }, true)).toMatchObject({
      edit: true,
      resubmit: false,
      revise: false,
      takedown: false,
    });
    expect(releaseActions({ ...base, status: 'rejected', editable: true }, true)).toMatchObject({
      edit: true,
      resubmit: true,
    });
  });
  it("e'lon qilingan — reviziya va olib tashlash (kutilayotgan so'rov bo'lmasa)", () => {
    expect(releaseActions({ ...base, status: 'published' }, true)).toMatchObject({
      edit: false,
      revise: true,
      takedown: true,
      territories: true,
    });
    expect(
      releaseActions(
        {
          ...base,
          status: 'published',
          pendingRevision: { id: 'r', status: 'pending_review', createdAt: '' },
          takedownRequested: true,
        },
        true,
      ),
    ).toMatchObject({ revise: false, takedown: false });
  });
  it('tekshiruvda yoki ruxsatsiz — hech narsa', () => {
    expect(
      Object.values(releaseActions({ ...base, status: 'published' }, false)).some(Boolean),
    ).toBe(false);
    expect(releaseActions({ ...base, status: 'in_review' }, true)).toMatchObject({
      edit: false,
      territories: false,
      lyrics: false,
    });
  });
});

describe('parseTerritories', () => {
  it('kodlarni normallashtiradi, takrorlarni olib tashlaydi, noto‘g‘rilarini ajratadi', () => {
    expect(parseTerritories(' uz, KZ;tj  uz, USA, 1A')).toEqual({
      codes: ['UZ', 'KZ', 'TJ'],
      invalid: ['USA', '1A'],
    });
    expect(parseTerritories('')).toEqual({ codes: [], invalid: [] });
  });
});

describe('labelProfilePatch', () => {
  const before: LabelProfile = {
    id: 'l',
    name: 'L',
    legalName: null,
    description: 'Eski',
    website: null,
    contactEmail: 'a@b.uz',
    contactPhone: null,
    countryCode: 'UZ',
    logoUrl: null,
    bannerUrl: null,
    socials: { instagram: 'https://instagram.com/l' },
    verified: true,
    status: 'active',
    role: 'owner',
  };
  it("faqat o'zgargan maydonlarni yuboradi", () => {
    expect(
      labelProfilePatch(before, {
        description: 'Eski',
        website: '',
        contactEmail: 'a@b.uz',
        contactPhone: '',
        socials: { instagram: 'https://instagram.com/l' },
      }),
    ).toEqual({});
  });
  it("bo'shatilgan maydon — null, ijtimoiy tarmoqlar to'liq yuboriladi", () => {
    expect(
      labelProfilePatch(before, {
        description: '  ',
        website: 'https://l.uz',
        contactEmail: 'a@b.uz',
        contactPhone: '',
        socials: { instagram: 'https://instagram.com/l', telegram: 'https://t.me/l' },
      }),
    ).toEqual({
      description: null,
      website: 'https://l.uz',
      socials: {
        instagram: 'https://instagram.com/l',
        telegram: 'https://t.me/l',
        youtube: '',
        tiktok: '',
      },
    });
  });
});

describe('session yo‘naltirish', () => {
  it('rolsiz sahifalar', () => {
    expect(isRolelessPath('/invitations')).toBe(true);
    expect(isRolelessPath('/invitations/x')).toBe(true);
    expect(isRolelessPath('/invitationsx')).toBe(false);
    expect(isRolelessPath(null)).toBe(false);
  });
  it('tuzatish kerak/rad etilgan ariza onboarding ga qaytaradi', () => {
    for (const s of ['submitted', 'in_review', 'needs_changes', 'rejected'])
      expect(applicationNeedsOnboarding(s)).toBe(true);
    for (const s of ['approved', null, undefined])
      expect(applicationNeedsOnboarding(s)).toBe(false);
  });
});

describe('server relizini tahrirlash (mock qatlami orqali)', () => {
  it('releaseToDraft / stateFromRelease trek id va maydonlarni saqlaydi', async () => {
    const api = mockGapsApi(() => 'artist');
    const r = await api.getRelease(mid(5));
    expect(r.status).toBe('rejected');
    expect(r.editable).toBe(true);
    const d = releaseToDraft(r);
    expect(d).toMatchObject({
      id: mid(5),
      title: r.title,
      primaryArtistId: r.primaryArtist.id,
      coverUploadId: r.cover?.uploadId,
    });
    expect(d.tracks).toHaveLength(r.tracks.length);
    const s = stateFromRelease(r);
    expect(s.id).toBe(mid(5));
    expect(s.tracks.map((t) => t.localId)).toEqual(r.tracks.map((t) => t.id));
  });
  it('lyrics, splits va hududlar xotirada saqlanadi; takedown bir marta', async () => {
    const api = mockGapsApi(() => 'artist');
    const r = await api.getRelease(mid(2));
    const trackId = r.tracks[0]!.id;
    const withLyrics = await api.saveLyrics(r.id, trackId, {
      language: 'uz-Latn',
      plainText: 'a\nb',
      syncedLrc: '[00:01.00]a\n[00:02.00]b',
    });
    expect(withLyrics.tracks[0]!.lyrics[0]).toMatchObject({
      lineCount: 2,
      syncedLrc: '[00:01.00]a\n[00:02.00]b',
    });
    const split = await api.saveSplits(r.id, trackId, [
      { holderType: 'artist', artistId: r.primaryArtist.id, shareBps: 10000 },
    ]);
    expect(split.tracks[0]!.splits).toHaveLength(1);
    const av = await api.setAvailability(r.id, { mode: 'include', territories: ['UZ'] });
    expect(av.availability).toMatchObject({ mode: 'include', territories: ['UZ'] });
    expect((await api.setAvailability(r.id, null)).availability).toBeNull();
    await api.requestTakedown(r.id, { reason: 'other', note: 'test' });
    expect((await api.getRelease(r.id)).takedownRequested).toBe(true);
  });
  it('to‘lov so‘rovi minimal va balans chegarasini tekshiradi', async () => {
    const api = mockGapsApi(() => 'artist');
    await expect(api.requestPayout(10)).rejects.toMatchObject({ code: 'PAYOUT_BELOW_MINIMUM' });
    const b = await api.payoutBalance();
    const pr = await api.requestPayout(b.minPayoutUzs);
    expect(pr.status).toBe('pending');
    expect((await api.payoutBalance()).availableUzs).toBe(b.availableUzs - b.minPayoutUzs);
  });
});

describe('tokenInviteText (I-11)', () => {
  it('leybl taklifi turiga qarab matn; ism ishlatilmaydi', async () => {
    expect(tokenInviteText(undefined)).toEqual({ key: 'invitationsX.tokenBody' });
    expect(tokenInviteText({ type: 'member', role: 'manager' })).toEqual({
      key: 'invitationsX.tokenBodyMember',
      role: 'manager',
    });
    expect(tokenInviteText({ type: 'artist', role: null })).toEqual({
      key: 'invitationsX.tokenBodyArtist',
    });
    const { uz } = await import('@/messages/uz');
    expect(uz.invitationsX.tokenBody).not.toContain('{name}');
    expect(uz.invitationsX.tokenTitleLabel).toContain('{label}');
  });
  it("mock: havola-taklifni ko'rish leybl nomini qaytaradi, holat pending", async () => {
    const api = mockGapsApi(() => 'listener');
    const inv = await api.previewInvitationToken('a'.repeat(30));
    expect(inv).toMatchObject({ status: 'pending', type: 'member', role: 'manager' });
    expect(inv.labelName.length).toBeGreaterThan(0);
  });
});
