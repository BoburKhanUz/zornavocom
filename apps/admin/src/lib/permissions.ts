import {
  DEFAULT_ROLE_PERMISSIONS,
  FOUR_EYES_ACTIONS,
  type AdminMe,
  type AdminPermission,
  type FourEyesAction,
} from '@zornavo/shared';

/**
 * UI darajasidagi ruxsatlar. Muhim: bu faqat ko'rinishni boshqaradi — haqiqiy tekshiruv API'da
 * (har bir endpoint o'z ruxsatini talab qiladi). UI'da yashirilgan amal API'da ham rad etiladi.
 */
export type SectionId =
  | 'dashboard'
  | 'analytics'
  | 'moderation'
  | 'catalog'
  | 'catalogNew'
  | 'media'
  | 'import'
  | 'duplicates'
  | 'history'
  | 'home'
  | 'playlists'
  | 'premieres'
  | 'banners'
  | 'pages'
  | 'translations'
  | 'users'
  | 'support'
  | 'privacy'
  | 'artists'
  | 'contracts'
  | 'fraud'
  | 'copyright'
  | 'reports'
  | 'presales'
  | 'plans'
  | 'payments'
  | 'royalties'
  | 'payoutRequests'
  | 'finance'
  | 'ads'
  | 'advertisers'
  | 'notifications'
  | 'health'
  | 'flags'
  | 'settings'
  | 'admins'
  | 'roles'
  | 'approvals'
  | 'logins'
  | 'ip'
  | 'audit'
  | 'integrations';

export const SECTION_PERMISSION: Record<SectionId, AdminPermission> = {
  dashboard: 'dashboard.view',
  analytics: 'analytics.view',
  moderation: 'moderation.review',
  catalog: 'catalog.read',
  catalogNew: 'catalog.write',
  media: 'catalog.read',
  import: 'catalog.import',
  duplicates: 'catalog.merge',
  history: 'catalog.read',
  home: 'editorial.manage',
  playlists: 'editorial.manage',
  premieres: 'editorial.manage',
  banners: 'editorial.manage',
  pages: 'cms.manage',
  translations: 'cms.manage',
  users: 'users.read',
  support: 'support.manage',
  privacy: 'privacy.manage',
  artists: 'partners.manage',
  contracts: 'contracts.manage',
  fraud: 'fraud.review',
  copyright: 'copyright.manage',
  reports: 'moderation.review',
  presales: 'moderation.review',
  plans: 'plans.manage',
  payments: 'billing.read',
  royalties: 'royalty.read',
  payoutRequests: 'payouts.execute',
  finance: 'billing.read',
  ads: 'ads.manage',
  advertisers: 'ads.manage',
  notifications: 'notifications.send',
  health: 'ops.view',
  flags: 'flags.manage',
  settings: 'settings.manage',
  admins: 'admins.manage',
  roles: 'roles.manage',
  approvals: 'security.manage',
  logins: 'security.manage',
  ip: 'security.manage',
  audit: 'audit.read',
  integrations: 'integrations.manage',
};

/** Qadam-baqadam qayta autentifikatsiya talab qilinadigan amallar. */
export const STEP_UP_ACTIONS = [
  'roles.change',
  'payouts.export',
  'royalties.approve',
  'settings.update',
  'bank.update',
  'admins.create',
  'ip_allowlist.update',
  'users.impersonate',
  'flags.update',
] as const;
export type StepUpAction = (typeof STEP_UP_ACTIONS)[number];

type MeLike = Pick<AdminMe, 'permissions'> | null | undefined;

export function hasPermission(me: MeLike, perm: AdminPermission): boolean {
  return !!me && me.permissions.includes(perm);
}

export function hasAll(me: MeLike, perms: readonly AdminPermission[]): boolean {
  return perms.every((p) => hasPermission(me, p));
}

export function canAccessSection(me: MeLike, section: SectionId): boolean {
  return hasPermission(me, SECTION_PERMISSION[section]);
}

/** URL yo'lidan bo'limni aniqlaydi (eng uzun mos prefiks). */
export const SECTION_PATHS: [string, SectionId][] = (
  [
    ['/', 'dashboard'],
    ['/analytics', 'analytics'],
    ['/moderation', 'moderation'],
    ['/catalog', 'catalog'],
    ['/catalog/new', 'catalogNew'],
    ['/catalog/media', 'media'],
    ['/catalog/import', 'import'],
    ['/catalog/duplicates', 'duplicates'],
    ['/catalog/history', 'history'],
    ['/editorial/home', 'home'],
    ['/editorial/playlists', 'playlists'],
    ['/editorial/premieres', 'premieres'],
    ['/editorial/banners', 'banners'],
    ['/editorial/pages', 'pages'],
    ['/editorial/translations', 'translations'],
    ['/users', 'users'],
    ['/support', 'support'],
    ['/privacy', 'privacy'],
    ['/artists', 'artists'],
    ['/contracts', 'contracts'],
    ['/fraud', 'fraud'],
    ['/copyright', 'copyright'],
    ['/reports', 'reports'],
    ['/presales', 'presales'],
    ['/plans', 'plans'],
    ['/payments', 'payments'],
    ['/royalties', 'royalties'],
    ['/payout-requests', 'payoutRequests'],
    ['/finance', 'finance'],
    ['/ads', 'ads'],
    ['/ads/advertisers', 'advertisers'],
    ['/notifications', 'notifications'],
    ['/ops/health', 'health'],
    ['/ops/flags', 'flags'],
    ['/settings', 'settings'],
    ['/security/admins', 'admins'],
    ['/security/roles', 'roles'],
    ['/security/approvals', 'approvals'],
    ['/security/logins', 'logins'],
    ['/security/ip', 'ip'],
    ['/audit', 'audit'],
    ['/integrations', 'integrations'],
  ] as [string, SectionId][]
).sort((a, b) => b[0].length - a[0].length);

export function sectionForPath(path: string): SectionId | null {
  for (const [prefix, id] of SECTION_PATHS) {
    if (prefix === '/' ? path === '/' : path === prefix || path.startsWith(`${prefix}/`)) return id;
  }
  return null;
}

/** To'rt ko'z qoidasi: so'rov yaratgan admin uni o'zi tasdiqlay olmaydi. */
export function requiresFourEyes(action: string): action is FourEyesAction {
  return (FOUR_EYES_ACTIONS as readonly string[]).includes(action);
}

export function canApproveRequest(
  me: Pick<AdminMe, 'permissions' | 'id'> | null | undefined,
  req: { requestedBy: string; status: string },
): boolean {
  return (
    !!me &&
    req.status === 'pending' &&
    req.requestedBy !== me.id &&
    hasPermission(me, 'security.manage')
  );
}

/** Rollar to'plamidan ruxsatlar birlashmasi (maxsus rollar ham qo'shiladi). */
export function permissionsForRoles(
  roleIds: string[],
  custom: Record<string, readonly AdminPermission[]> = {},
): AdminPermission[] {
  const set = new Set<AdminPermission>();
  for (const r of roleIds) {
    const perms =
      (DEFAULT_ROLE_PERMISSIONS as Record<string, readonly AdminPermission[]>)[r] ??
      custom[r] ??
      [];
    perms.forEach((p) => set.add(p));
  }
  return [...set];
}
