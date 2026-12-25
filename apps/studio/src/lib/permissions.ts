/**
 * Studio ruxsat yordamchilari. UI faqat ko'rinishni boshqaradi — haqiqiy tekshiruv API'da.
 */
import {
  PUBLISHER_SCOPE_ALL,
  PUBLISHER_SCOPE_INDEPENDENT,
  type ArtistLabelMembership,
  type LabelMemberRole,
  type PublisherScope,
  type ReleaseDetail,
  type ReleaseSummary,
  type Role,
  type StudioContextResponse,
} from '@zornavo/shared';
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
  /** San'atkorning leybl a'zoliklari (bir nechta bo'lishi mumkin). Bo'sh — faqat mustaqil. */
  artistLabels: ArtistLabelMembership[];
  labelRole: LabelMemberRole | null;
}

/** Kabinet rejimiga kirish uchun kerakli rol. */
export function requiredRole(mode: StudioMode): Role {
  return mode === 'artist' ? 'artist' : 'label_member';
}

export type AccessDecision =
  | { kind: 'allow' }
  | { kind: 'redirect'; to: StudioMode }
  | { kind: 'onboarding' }
  | { kind: 'denied' };

export function decideAccess(
  mode: StudioMode,
  roles: Role[],
  hasPendingApplication = false,
): AccessDecision {
  if (roles.includes(requiredRole(mode))) return { kind: 'allow' };
  const other: StudioMode = mode === 'artist' ? 'label' : 'artist';
  if (roles.includes(requiredRole(other))) return { kind: 'redirect', to: other };
  if (hasPendingApplication) return { kind: 'onboarding' };
  return { kind: 'denied' };
}

const LABEL_ROLE_ACTIONS: Record<LabelMemberRole, StudioAction[]> = {
  owner: [
    'release.upload',
    'release.uploadOnBehalf',
    'profile.edit',
    'revenue.view',
    'payout.request',
    'contract.sign',
    'roster.manage',
    'team.manage',
    'comments.reply',
    'bank.edit',
  ],
  manager: [
    'release.upload',
    'release.uploadOnBehalf',
    'profile.edit',
    'revenue.view',
    'roster.manage',
    'comments.reply',
  ],
  viewer: ['revenue.view'],
};

const activeMembership = (ctx: StudioContext, labelId: string) =>
  ctx.artistLabels.find((m) => m.labelId === labelId && m.status === 'active');

/**
 * Amalga ruxsat. San'atkor rejimida `scope` — qaysi relizlar doirasi:
 * yo'q/'all'/'independent' — san'atkorning o'zi (mustaqil relizlar har doim o'ziniki),
 * leybl id — shu leybl bergan ruxsatlar.
 */
export function can(
  mode: StudioMode,
  ctx: StudioContext,
  action: StudioAction,
  scope?: PublisherScope,
): boolean {
  if (mode === 'label') {
    if (!ctx.roles.includes('label_member') || !ctx.labelRole) return false;
    return LABEL_ROLE_ACTIONS[ctx.labelRole].includes(action);
  }
  if (!ctx.roles.includes('artist')) return false;
  if (action === 'roster.manage' || action === 'team.manage' || action === 'release.uploadOnBehalf')
    return false;
  if (!scope || scope === PUBLISHER_SCOPE_ALL || scope === PUBLISHER_SCOPE_INDEPENDENT) return true;
  const m = activeMembership(ctx, scope);
  if (action === 'release.upload') return !!m?.permissions.canUpload;
  // Leybl relizlari daromadi leyblga tushadi: ko'rish leybl ruxsatiga bog'liq, to'lov va bank leybl orqali
  if (action === 'revenue.view')
    return !!ctx.artistLabels.find((x) => x.labelId === scope)?.permissions.canViewRevenue;
  if (action === 'payout.request' || action === 'bank.edit') return false;
  return true;
}

/**
 * Daromad bo'linishini o'zgartirish mumkinmi (API `PolicyService.canControlRevenue` bilan bir xil qoida):
 * leybl relizi (`publisherLabel`) — faqat shu leybl EGASI; artist relizi — artist profili EGASI (menejer emas)
 * yoki artist bilan bog'langan leybl egasi. Aks holda API `403 SPLIT_OWNER_REQUIRED` qaytaradi.
 * Kontekstda rollar ro'yxati bo'lmasa (eski API) — ruxsat beriladi, xato aniq matn bilan ko'rsatiladi.
 */
export function canEditSplits(
  ctx: Pick<StudioContextResponse, 'artist' | 'label' | 'artists' | 'labels'>,
  release: Pick<ReleaseDetail, 'publisherLabel' | 'primaryArtist'>,
): boolean {
  const labels = ctx.labels ?? (ctx.label ? [ctx.label] : []);
  if (release.publisherLabel)
    return labels.some((l) => l.id === release.publisherLabel!.id && l.role === 'owner');
  const artistRole =
    ctx.artists?.find((a) => a.id === release.primaryArtist.id)?.role ??
    (!ctx.artists && ctx.artist?.id === release.primaryArtist.id ? 'owner' : null);
  if (artistRole) return artistRole === 'owner';
  return labels.some((l) => l.role === 'owner');
}

/** Yuklash ustasidagi "Kim nashr qiladi?" variantlari: null — mustaqil, so'ng yuklashga ruxsat bergan faol leybllar. */
export function publisherOptions(ctx: StudioContext): (string | null)[] {
  return [
    null,
    ...ctx.artistLabels
      .filter((m) => m.status === 'active' && m.permissions.canUpload)
      .map((m) => m.labelId),
  ];
}

/** Statistika filtri: barcha a'zoliklar (tugaganlari ham — eski relizlar statistikasi qoladi). */
export function statsScopes(ctx: StudioContext): PublisherScope[] {
  return [
    PUBLISHER_SCOPE_ALL,
    PUBLISHER_SCOPE_INDEPENDENT,
    ...ctx.artistLabels.map((m) => m.labelId),
  ];
}

/** Daromad filtri: mustaqil + daromadni ko'rishga ruxsat bergan leybllar. */
export function revenueScopes(ctx: StudioContext): PublisherScope[] {
  return [
    PUBLISHER_SCOPE_ALL,
    PUBLISHER_SCOPE_INDEPENDENT,
    ...ctx.artistLabels.filter((m) => m.permissions.canViewRevenue).map((m) => m.labelId),
  ];
}

/** Reliz tanlangan doiraga tegishlimi. */
export function inScope(release: Pick<ReleaseSummary, 'labelId'>, scope: PublisherScope): boolean {
  if (scope === PUBLISHER_SCOPE_ALL) return true;
  if (scope === PUBLISHER_SCOPE_INDEPENDENT) return release.labelId === null;
  return release.labelId === scope;
}

/** Leybl kabineti faqat o'z relizlarini ko'radi (san'atkorning mustaqil yoki boshqa leybl relizlari emas). */
export function labelOwnsRelease(
  labelId: string,
  release: Pick<ReleaseSummary, 'labelId'>,
): boolean {
  return release.labelId === labelId;
}
