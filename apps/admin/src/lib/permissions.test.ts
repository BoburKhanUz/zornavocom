import { describe, expect, it } from 'vitest';
import { ADMIN_PERMISSIONS } from '@zornavo/shared';
import { canAccessSection, canApproveRequest, hasPermission, permissionsForRoles, requiresFourEyes, sectionForPath, SECTION_PERMISSION } from './permissions';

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
    expect(hasPermission(admin, 'catalog.edit')).toBe(true);
    expect(hasPermission(admin, 'admins.manage')).toBe(false);
    expect(hasPermission(admin, 'roles.manage')).toBe(false);
    expect(ADMIN_PERMISSIONS.every((p) => hasPermission(superAdmin, p))).toBe(true);
  });
  it('null user has no access', () => {
    expect(hasPermission(null, 'dashboard.view')).toBe(false);
    expect(canAccessSection(undefined, 'dashboard')).toBe(false);
  });
  it('every section maps to a known permission', () => {
    for (const p of Object.values(SECTION_PERMISSION)) expect(ADMIN_PERMISSIONS).toContain(p);
  });
  it('resolves sections from paths by longest prefix', () => {
    expect(sectionForPath('/')).toBe('dashboard');
    expect(sectionForPath('/catalog')).toBe('catalog');
    expect(sectionForPath('/catalog/import')).toBe('import');
    expect(sectionForPath('/users/u1')).toBe('users');
    expect(sectionForPath('/usersx')).toBeNull();
    expect(sectionForPath('/unknown')).toBeNull();
  });
  it('enforces four-eyes: requester cannot approve own request', () => {
    expect(requiresFourEyes('royalties.approve')).toBe(true);
    expect(requiresFourEyes('catalog.edit')).toBe(false);
    const req = { requestedBy: 's1', status: 'pending' };
    expect(canApproveRequest(superAdmin, req)).toBe(false);
    expect(canApproveRequest({ ...superAdmin, id: 's2' }, req)).toBe(true);
    expect(canApproveRequest({ ...superAdmin, id: 's2' }, { ...req, status: 'approved' })).toBe(false);
    expect(canApproveRequest(moderator, req)).toBe(false);
  });
});
