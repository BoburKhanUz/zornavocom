import { describe, expect, it } from 'vitest';
import type { ArtistLabelMembership } from '@zornavo/shared';
import {
  can,
  decideAccess,
  inScope,
  labelOwnsRelease,
  publisherOptions,
  revenueScopes,
  statsScopes,
  type StudioContext,
} from './permissions';

const m = (
  labelId: string,
  p: Partial<ArtistLabelMembership['permissions']>,
  status: ArtistLabelMembership['status'] = 'active',
): ArtistLabelMembership => ({
  labelId,
  labelName: labelId,
  labelVerified: true,
  status,
  joinedAt: '2025-01-01',
  permissions: { canUpload: false, canEditProfile: false, canViewRevenue: false, ...p },
});

const indie: StudioContext = { roles: ['listener', 'artist'], artistLabels: [], labelRole: null };
const multi: StudioContext = {
  roles: ['listener', 'artist'],
  artistLabels: [
    m('lbl-a', { canUpload: true, canViewRevenue: true }),
    m('lbl-b', { canUpload: false }),
    m('lbl-old', { canUpload: true, canViewRevenue: true }, 'ended'),
  ],
  labelRole: null,
};
const viewer: StudioContext = {
  roles: ['listener', 'label_member'],
  artistLabels: [],
  labelRole: 'viewer',
};
const owner: StudioContext = {
  roles: ['listener', 'label_member', 'artist'],
  artistLabels: [],
  labelRole: 'owner',
};

describe('kabinetga kirish', () => {
  it("to'g'ri rol — ruxsat", () => {
    expect(decideAccess('artist', indie.roles)).toEqual({ kind: 'allow' });
    expect(decideAccess('label', owner.roles)).toEqual({ kind: 'allow' });
  });
  it("boshqa kabinet roli — yo'naltirish", () => {
    expect(decideAccess('label', indie.roles)).toEqual({ kind: 'redirect', to: 'artist' });
    expect(decideAccess('artist', viewer.roles)).toEqual({ kind: 'redirect', to: 'label' });
  });
  it("rol yo'q — ariza holati yoki rad", () => {
    expect(decideAccess('artist', ['listener'], true)).toEqual({ kind: 'onboarding' });
    expect(decideAccess('artist', ['listener'])).toEqual({ kind: 'denied' });
  });
});

describe('amallar', () => {
  it("mustaqil san'atkor", () => {
    expect(can('artist', indie, 'release.upload')).toBe(true);
    expect(can('artist', indie, 'payout.request')).toBe(true);
    expect(can('artist', indie, 'roster.manage')).toBe(false);
  });
  it("bir nechta leybldagi san'atkor: mustaqil relizlar har doim o'ziniki", () => {
    expect(can('artist', multi, 'release.upload')).toBe(true);
    expect(can('artist', multi, 'release.upload', 'independent')).toBe(true);
    expect(can('artist', multi, 'revenue.view', 'all')).toBe(true);
    expect(can('artist', multi, 'bank.edit')).toBe(true);
    expect(can('artist', multi, 'profile.edit')).toBe(true);
  });
  it('leybl doirasida — shu leybl ruxsatlari', () => {
    expect(can('artist', multi, 'release.upload', 'lbl-a')).toBe(true);
    expect(can('artist', multi, 'release.upload', 'lbl-b')).toBe(false);
    expect(can('artist', multi, 'release.upload', 'lbl-old')).toBe(false); // a'zolik tugagan
    expect(can('artist', multi, 'release.upload', 'lbl-unknown')).toBe(false);
    expect(can('artist', multi, 'revenue.view', 'lbl-a')).toBe(true);
    expect(can('artist', multi, 'revenue.view', 'lbl-b')).toBe(false);
    expect(can('artist', multi, 'payout.request', 'lbl-a')).toBe(false); // leybl orqali to'lanadi
  });
  it('leybl rollari', () => {
    expect(can('label', viewer, 'release.uploadOnBehalf')).toBe(false);
    expect(can('label', viewer, 'revenue.view')).toBe(true);
    expect(can('label', owner, 'team.manage')).toBe(true);
    expect(can('label', { ...owner, labelRole: 'manager' }, 'team.manage')).toBe(false);
    expect(can('label', { ...owner, labelRole: 'manager' }, 'roster.manage')).toBe(true);
  });
});

describe('nashriyotchi doiralari', () => {
  it('yuklash ustasi variantlari: mustaqil + yuklashga ruxsat bergan faol leybllar', () => {
    expect(publisherOptions(indie)).toEqual([null]);
    expect(publisherOptions(multi)).toEqual([null, 'lbl-a']);
  });
  it('statistika barcha leybllar, daromad faqat ruxsat berganlar', () => {
    expect(statsScopes(multi)).toEqual(['all', 'independent', 'lbl-a', 'lbl-b', 'lbl-old']);
    expect(revenueScopes(multi)).toEqual(['all', 'independent', 'lbl-a', 'lbl-old']);
  });
  it("relizlarni doira bo'yicha filtrlash va leybl egaligi", () => {
    const indieRel = { labelId: null };
    const aRel = { labelId: 'lbl-a' };
    expect(inScope(indieRel, 'independent')).toBe(true);
    expect(inScope(aRel, 'independent')).toBe(false);
    expect(inScope(aRel, 'lbl-a')).toBe(true);
    expect(inScope(aRel, 'all')).toBe(true);
    expect(labelOwnsRelease('lbl-a', aRel)).toBe(true);
    expect(labelOwnsRelease('lbl-a', indieRel)).toBe(false);
    expect(labelOwnsRelease('lbl-b', aRel)).toBe(false);
  });
});
