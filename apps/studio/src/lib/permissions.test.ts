import { describe, expect, it } from 'vitest';
import { can, decideAccess, type StudioContext } from './permissions';

const indie: StudioContext = { roles: ['listener', 'artist'], artistLabelPermissions: null, labelRole: null };
const signed: StudioContext = { roles: ['listener', 'artist'], artistLabelPermissions: { canUpload: false, canEditProfile: true, canViewRevenue: false }, labelRole: null };
const viewer: StudioContext = { roles: ['listener', 'label_member'], artistLabelPermissions: null, labelRole: 'viewer' };
const owner: StudioContext = { roles: ['listener', 'label_member', 'artist'], artistLabelPermissions: null, labelRole: 'owner' };

describe('kabinetga kirish', () => {
  it('to\'g\'ri rol — ruxsat', () => {
    expect(decideAccess('artist', indie.roles)).toEqual({ kind: 'allow' });
    expect(decideAccess('label', owner.roles)).toEqual({ kind: 'allow' });
  });
  it('boshqa kabinet roli — yo\'naltirish', () => {
    expect(decideAccess('label', indie.roles)).toEqual({ kind: 'redirect', to: 'artist' });
    expect(decideAccess('artist', viewer.roles)).toEqual({ kind: 'redirect', to: 'label' });
  });
  it('rol yo\'q — ariza holati yoki rad', () => {
    expect(decideAccess('artist', ['listener'], true)).toEqual({ kind: 'onboarding' });
    expect(decideAccess('artist', ['listener'])).toEqual({ kind: 'denied' });
  });
});

describe('amallar', () => {
  it('mustaqil san\'atkor', () => {
    expect(can('artist', indie, 'release.upload')).toBe(true);
    expect(can('artist', indie, 'payout.request')).toBe(true);
    expect(can('artist', indie, 'roster.manage')).toBe(false);
  });
  it('leybldagi san\'atkor leybl ruxsatlariga bog\'liq', () => {
    expect(can('artist', signed, 'release.upload')).toBe(false);
    expect(can('artist', signed, 'profile.edit')).toBe(true);
    expect(can('artist', signed, 'revenue.view')).toBe(false);
    expect(can('artist', signed, 'bank.edit')).toBe(false);
  });
  it('leybl rollari', () => {
    expect(can('label', viewer, 'release.uploadOnBehalf')).toBe(false);
    expect(can('label', viewer, 'revenue.view')).toBe(true);
    expect(can('label', owner, 'team.manage')).toBe(true);
    expect(can('label', { ...owner, labelRole: 'manager' }, 'team.manage')).toBe(false);
    expect(can('label', { ...owner, labelRole: 'manager' }, 'roster.manage')).toBe(true);
  });
});
