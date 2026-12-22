/**
 * Studio ruxsat yordamchilari. UI faqat ko'rinishni boshqaradi — haqiqiy tekshiruv API'da.
 */
import type { LabelArtistPermissions, LabelMemberRole, Role } from '@zornavo/shared';
import type { StudioMode } from './mode';

export type StudioAction =
  | 'release.upload'
  | 'release.uploadOnBehalf'
  | 'profile.edit'
  | 'revenue.view'
  | 'payout.request'
  | 'contract.sign'
  | 'roster.manage'
  | 'team.manage'
  | 'comments.reply'
  | 'bank.edit';

export interface StudioContext {
  roles: Role[];
  /** San'atkor leyblga tegishli bo'lsa leybl bergan ruxsatlar; mustaqil bo'lsa null. */
  artistLabelPermissions: LabelArtistPermissions | null;
  labelRole: LabelMemberRole | null;
}

/** Kabinet rejimiga kirish uchun kerakli rol. */
export function requiredRole(mode: StudioMode): Role {
  return mode === 'artist' ? 'artist' : 'label_member';
}

export type AccessDecision = { kind: 'allow' } | { kind: 'redirect'; to: StudioMode } | { kind: 'onboarding' } | { kind: 'denied' };

export function decideAccess(mode: StudioMode, roles: Role[], hasPendingApplication = false): AccessDecision {
  if (roles.includes(requiredRole(mode))) return { kind: 'allow' };
  const other: StudioMode = mode === 'artist' ? 'label' : 'artist';
  if (roles.includes(requiredRole(other))) return { kind: 'redirect', to: other };
  if (hasPendingApplication) return { kind: 'onboarding' };
  return { kind: 'denied' };
}

const LABEL_ROLE_ACTIONS: Record<LabelMemberRole, StudioAction[]> = {
  owner: ['release.upload', 'release.uploadOnBehalf', 'profile.edit', 'revenue.view', 'payout.request', 'contract.sign', 'roster.manage', 'team.manage', 'comments.reply', 'bank.edit'],
  manager: ['release.upload', 'release.uploadOnBehalf', 'profile.edit', 'revenue.view', 'roster.manage', 'comments.reply'],
  viewer: ['revenue.view'],
};

export function can(mode: StudioMode, ctx: StudioContext, action: StudioAction): boolean {
  if (mode === 'label') {
    if (!ctx.roles.includes('label_member') || !ctx.labelRole) return false;
    return LABEL_ROLE_ACTIONS[ctx.labelRole].includes(action);
  }
  if (!ctx.roles.includes('artist')) return false;
  if (action === 'roster.manage' || action === 'team.manage' || action === 'release.uploadOnBehalf') return false;
  const p = ctx.artistLabelPermissions;
  if (!p) return true; // mustaqil san'atkor — hamma narsa o'zida
  if (action === 'release.upload') return p.canUpload;
  if (action === 'profile.edit') return p.canEditProfile;
  // Leyblga tegishli san'atkorning daromadi leyblga tushadi; to'lov so'rovi va bank rekvizitlari leybl orqali
  if (action === 'revenue.view') return p.canViewRevenue;
  if (action === 'payout.request' || action === 'bank.edit') return false;
  return true;
}
