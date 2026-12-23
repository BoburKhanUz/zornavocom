/**
 * Platformadagi rollar. Bitta foydalanuvchi bir nechta rolga ega bo'lishi mumkin.
 * `staff` — faqat admin panelga kirish belgisi; aniq vakolatlar AdminRole + Permission orqali (ADMIN_PERMISSIONS).
 */
export const ROLES = ['listener', 'artist', 'label_member', 'staff'] as const;
export type Role = (typeof ROLES)[number];

/**
 * Admin panel ruxsatlari (permissions.code) — API guard'lari (@RequirePermission), seed va admin UI uchun
 * YAGONA manba. Nomlash: `<bo'lim>.<amal>`; amallar: view/read (ko'rish), write (tahrirlash), manage (to'liq
 * boshqarish) yoki aniq fe'l (merge, block, refund, approve...). Super admin — AdminRole.grantsAll.
 * Yangi ruxsat qo'shilsa: seed.ts PERMISSIONS, DEFAULT_ROLE_PERMISSIONS va admin i18n (`perms.*`) ham yangilanadi.
 */
export const ADMIN_PERMISSIONS = [
  'dashboard.view',
  'analytics.view',
  'moderation.review',
  'moderation.takedown',
  'catalog.read',
  'catalog.write',
  'catalog.merge',
  'catalog.import',
  'editorial.manage',
  'cms.manage',
  'users.read',
  'users.block',
  'users.roles',
  'users.impersonate',
  'support.manage',
  'privacy.manage',
  'partners.manage',
  'contracts.manage',
  'fraud.review',
  'copyright.manage',
  'plans.manage',
  'billing.read',
  'billing.refund',
  'royalty.read',
  'royalty.calculate',
  'royalty.approve',
  'payouts.execute',
  'ads.manage',
  'notifications.send',
  'settings.manage',
  'ops.view',
  'ops.manage',
  'flags.manage',
  'admins.manage',
  'roles.manage',
  'security.manage',
  'audit.read',
  /** Uchinchi tomon integratsiya kalitlari seyfi (faqat super admin). */
  'integrations.manage',
] as const;
export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

/** Leybl ichidagi rollar. */
export const LABEL_MEMBER_ROLES = ['owner', 'manager', 'viewer'] as const;
export type LabelMemberRole = (typeof LABEL_MEMBER_ROLES)[number];

/** Interfeys tillari: o'zbek (lotin), o'zbek (kirill), rus, ingliz. */
export const LOCALES = ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'uz-Latn';

/** Kirish usullari. */
export const AUTH_PROVIDERS = ['phone', 'email', 'google', 'telegram', 'apple'] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

/** Kontent (trek, albom, video) holatlari. */
export const CONTENT_STATUSES = [
  'draft',
  'processing',
  'in_review',
  'rejected',
  'scheduled',
  'published',
  'taken_down',
] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const RELEASE_TYPES = ['single', 'ep', 'album', 'compilation'] as const;
export type ReleaseType = (typeof RELEASE_TYPES)[number];

/** Audio sifat variantlari (HLS, AAC kbps). */
export const AUDIO_QUALITIES = ['low', 'normal', 'high', 'lossless'] as const;
export type AudioQuality = (typeof AUDIO_QUALITIES)[number];
export const AUDIO_BITRATES: Record<Exclude<AudioQuality, 'lossless'>, number> = {
  low: 64,
  normal: 128,
  high: 256,
};

/** Tinglash qayerdan boshlangani (statistika uchun). */
export const PLAY_SOURCES = ['search', 'recommendation', 'playlist', 'album', 'artist', 'radio', 'chart', 'library', 'share', 'other', 'oqim'] as const;
export type PlaySource = (typeof PLAY_SOURCES)[number];

export const PLAN_CODES = ['free', 'individual', 'duo', 'family', 'student'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const PAYMENT_PROVIDERS = ['click', 'payme', 'uzum', 'card'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export const SMS_PROVIDERS = ['eskiz', 'playmobile', 'onlinegroup'] as const;
export type SmsProvider = (typeof SMS_PROVIDERS)[number];

/** Panellar va ularning subdomenlari. */
export const APP_HOSTS = {
  web: 'zornavo.com',
  artist: 'artist.zornavo.com',
  label: 'leybl.zornavo.com',
  labelAlias: 'label.zornavo.com',
  admin: 'admin.zornavo.com',
  api: 'api.zornavo.com',
  cdn: 'cdn.zornavo.com',
  adv: 'adv.zornavo.com',
} as const;
