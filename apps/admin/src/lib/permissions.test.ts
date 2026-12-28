import { describe, expect, it } from 'vitest';
import {
  ADMIN_PERMISSIONS,
  BUILTIN_ADMIN_ROLES,
  DEFAULT_ROLE_PERMISSIONS,
  SUPER_ADMIN_ONLY_PERMISSIONS,
} from '@zornavo/shared';
import {
  canAccessSection,
  canApproveRequest,
  hasPermission,
  permissionsForRoles,
  requiresFourEyes,
  sectionForPath,
  SECTION_PERMISSION,
} from './permissions';

const moderator = { id: 'm1', permissions: permissionsForRoles(['moderator']) };
const admin = { id: 'a1', permissions: permissionsForRoles(['admin']) };
const superAdmin = { id: 's1', permissions: permissionsForRoles(['super_admin']) };

describe('admin permissions', () => {
  it('moderator sees moderation but not finance/settings/security', () => {
    expect(canAccessSection(moderator, 'moderation')).toBe(true);
    expect(canAccessSection(moderator, 'dashboard')).toBe(true);
    expect(canAccessSection(moderator, 'royalties')).toBe(false);
    expect(canAccessSection(moderator, 'settings')).toBe(false);
    expect(canAccessSection(moderator, 'roles')).toBe(false);
  });
  it('admin lacks super-admin-only permissions; super admin has everything', () => {
    expect(hasPermission(admin, 'catalog.write')).toBe(true);
    expect(hasPermission(admin, 'admins.manage')).toBe(false);
    expect(hasPermission(admin, 'roles.manage')).toBe(false);
    expect(ADMIN_PERMISSIONS.every((p) => hasPermission(superAdmin, p))).toBe(true);
  });
  it('null user has no access', () => {
    expect(hasPermission(null, 'dashboard.view')).toBe(false);
    expect(canAccessSection(undefined, 'dashboard')).toBe(false);
  });
  it('builtin roles only grant known permissions; admin = all minus super-admin-only', () => {
    for (const r of BUILTIN_ADMIN_ROLES)
      for (const p of DEFAULT_ROLE_PERMISSIONS[r]) expect(ADMIN_PERMISSIONS).toContain(p);
    expect(new Set(admin.permissions)).toEqual(
      new Set(ADMIN_PERMISSIONS.filter((p) => !SUPER_ADMIN_ONLY_PERMISSIONS.includes(p))),
    );
  });
  it('every permission is reachable from at least one admin UI section or action', () => {
    // UI'da ishlatilmaydigan ruxsatlar faqat API amallariga tegishli (ro'yxatga qo'shishdan oldin o'ylang).
    const apiOnly = new Set(['moderation.takedown', 'ops.manage']);
    const used = new Set<string>([
      ...Object.values(SECTION_PERMISSION),
      'catalog.write',
      'users.block',
      'users.roles',
      'users.impersonate',
      'billing.refund',
      'royalty.calculate',
      'royalty.approve',
      'payouts.execute',
    ]);
    for (const p of ADMIN_PERMISSIONS) expect(used.has(p) || apiOnly.has(p)).toBe(true);
  });
  it('maps sections to the merged permission names', () => {
    expect(SECTION_PERMISSION.duplicates).toBe('catalog.merge');
    expect(SECTION_PERMISSION.artists).toBe('partners.manage');
    expect(SECTION_PERMISSION.audit).toBe('audit.read');
    expect(canAccessSection(moderator, 'copyright')).toBe(true);
    expect(canAccessSection(moderator, 'duplicates')).toBe(false);
  });
  it('every section maps to a known permission', () => {
    for (const p of Object.values(SECTION_PERMISSION)) expect(ADMIN_PERMISSIONS).toContain(p);
  });
  it('gates the new media/advertisers sections by catalog.read / ads.manage', () => {
    expect(SECTION_PERMISSION.media).toBe('catalog.read');
    expect(SECTION_PERMISSION.advertisers).toBe('ads.manage');
    expect(canAccessSection(moderator, 'advertisers')).toBe(hasPermission(moderator, 'ads.manage'));
    expect(canAccessSection(admin, 'advertisers')).toBe(true);
  });
  it('resolves sections from paths by longest prefix', () => {
    expect(sectionForPath('/')).toBe('dashboard');
    expect(sectionForPath('/catalog')).toBe('catalog');
    expect(sectionForPath('/catalog/import')).toBe('import');
    expect(sectionForPath('/catalog/new')).toBe('catalogNew');
    expect(SECTION_PERMISSION.catalogNew).toBe('catalog.write');
    expect(sectionForPath('/catalog/media')).toBe('media');
    expect(sectionForPath('/ads/advertisers')).toBe('advertisers');
    expect(sectionForPath('/ads/c1')).toBe('ads');
    expect(sectionForPath('/users/u1')).toBe('users');
    expect(sectionForPath('/usersx')).toBeNull();
    expect(sectionForPath('/unknown')).toBeNull();
  });
  it('enforces four-eyes: requester cannot approve own request', () => {
    expect(requiresFourEyes('royalties.approve')).toBe(true);
    expect(requiresFourEyes('catalog.write')).toBe(false);
    const req = { requestedBy: 's1', status: 'pending' };
    expect(canApproveRequest(superAdmin, req)).toBe(false);
    expect(canApproveRequest({ ...superAdmin, id: 's2' }, req)).toBe(true);
    expect(canApproveRequest({ ...superAdmin, id: 's2' }, { ...req, status: 'approved' })).toBe(
      false,
    );
    expect(canApproveRequest(moderator, req)).toBe(false);
  });
});
