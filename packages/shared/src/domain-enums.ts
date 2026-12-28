/**
 * Ma'lumotlar bazasi (Prisma) enumlari bilan bir xil bo'lgan domen enumlari.
 * `apps/api/prisma/schema.prisma` dagi enum qiymatlari shu ro'yxatlar bilan mos bo'lishi shart
 * (api ichidagi test buni tekshiradi). Yangi qiymat qo'shilsa ikkala joyga ham qo'shing.
 */
import { PAYMENT_PROVIDERS } from './enums';

// ---------- Akkauntlar va xavfsizlik ----------
export const USER_STATUSES = ['active', 'blocked', 'pending_deletion', 'deleted'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const GENDERS = ['male', 'female', 'other', 'undisclosed'] as const;
export type Gender = (typeof GENDERS)[number];

export const DEVICE_PLATFORMS = ['web', 'ios', 'android', 'desktop', 'tv', 'car', 'other'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

export const SESSION_REVOKE_REASONS = [
  'logout',
  'user_revoked',
  'admin_revoked',
  'reuse_detected',
  'password_changed',
  'expired',
  'account_blocked',
] as const;
export type SessionRevokeReason = (typeof SESSION_REVOKE_REASONS)[number];

export const OTP_PURPOSES = [
  'login',
  'link_phone',
  'change_phone',
  'contract_sign',
  'step_up',
  'payout_confirm',
  'artist_link',
] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export const MFA_FACTOR_TYPES = ['totp', 'sms'] as const;
export type MfaFactorType = (typeof MFA_FACTOR_TYPES)[number];

export const SMS_STATUSES = ['pending', 'sent', 'delivered', 'failed'] as const;
export type SmsStatus = (typeof SMS_STATUSES)[number];

export const BAN_SCOPES = ['full', 'comments', 'uploads', 'payments'] as const;
export type BanScope = (typeof BAN_SCOPES)[number];

export const DATA_REQUEST_TYPES = ['export', 'delete'] as const;
export type DataRequestType = (typeof DATA_REQUEST_TYPES)[number];

export const DATA_REQUEST_STATUSES = [
  'pending',
  'processing',
  'completed',
  'rejected',
  'cancelled',
] as const;
export type DataRequestStatus = (typeof DATA_REQUEST_STATUSES)[number];

// ---------- Katalog ----------
export const ARTIST_MEMBER_ROLES = ['owner', 'manager'] as const;
export type ArtistMemberRole = (typeof ARTIST_MEMBER_ROLES)[number];

/** Artist, leybl, reklama beruvchi profili holati. */
export const PARTNER_STATUSES = ['pending', 'active', 'suspended'] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

export const PARTNER_KINDS = ['artist', 'label'] as const;
export type PartnerKind = (typeof PARTNER_KINDS)[number];

export const APPLICATION_STATUSES = [
  'draft',
  'submitted',
  'in_review',
  'needs_changes',
  'approved',
  'rejected',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const CLAIM_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const INVITATION_STATUSES = [
  'pending',
  'accepted',
  'declined',
  'revoked',
  'expired',
] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export const LABEL_INVITATION_TYPES = ['member', 'artist'] as const;
export type LabelInvitationType = (typeof LABEL_INVITATION_TYPES)[number];

export const LABEL_ARTIST_STATUSES = ['active', 'ended'] as const;
export type LabelArtistStatus = (typeof LABEL_ARTIST_STATUSES)[number];

/** Trek/albom huquq egasi: mustaqil artist yoki leybl. */
export const RIGHTS_HOLDER_TYPES = ['artist', 'label'] as const;
export type RightsHolderType = (typeof RIGHTS_HOLDER_TYPES)[number];

export const TRACK_ARTIST_ROLES = ['primary', 'featured', 'remixer'] as const;
export type TrackArtistRole = (typeof TRACK_ARTIST_ROLES)[number];

export const CREDIT_ROLES = [
  'performer',
  'vocalist',
  'featured',
  'lyricist',
  'composer',
  'producer',
  'arranger',
  'mixing_engineer',
  'mastering_engineer',
  'remixer',
  'musician',
  'other',
] as const;
export type CreditRole = (typeof CREDIT_ROLES)[number];

export const TAKEDOWN_REASONS = [
  'copyright',
  'rights_holder_request',
  'label_request',
  'legal',
  'policy_violation',
  'quality',
  'other',
] as const;
export type TakedownReason = (typeof TAKEDOWN_REASONS)[number];

// ---------- Media ----------
export const MEDIA_ASSET_KINDS = [
  'audio_original',
  'audio_stream',
  'audio_preview',
  'audio_ringtone',
  'image_original',
  'image_variant',
  'video_original',
  'video_stream',
  'video_thumbnail',
  'waveform',
  'document',
] as const;
export type MediaAssetKind = (typeof MEDIA_ASSET_KINDS)[number];

export const MEDIA_USAGES = [
  'track_audio',
  'cover',
  'avatar',
  'banner',
  'logo',
  'video',
  'ringtone',
  'lyrics',
  'contract',
  'application_document',
  'claim_evidence',
  'ad_creative',
  'genre_icon',
  'playlist_cover',
  'cms',
  'import',
  'data_export',
  'other',
  'video_thumbnail',
] as const;
export type MediaUsage = (typeof MEDIA_USAGES)[number];

export const MEDIA_ASSET_STATUSES = [
  'pending_upload',
  'uploaded',
  'processing',
  'ready',
  'failed',
  'deleted',
] as const;
export type MediaAssetStatus = (typeof MEDIA_ASSET_STATUSES)[number];

export const VIDEO_QUALITIES = ['p240', 'p360', 'p480', 'p720', 'p1080', 'p1440', 'p2160'] as const;
export type VideoQuality = (typeof VIDEO_QUALITIES)[number];

export const VIDEO_SOURCES = ['upload', 'youtube'] as const;
export type VideoSource = (typeof VIDEO_SOURCES)[number];

export const VIDEO_TYPES = [
  'music_video',
  'lyric_video',
  'live',
  'behind_the_scenes',
  'visualizer',
  'other',
] as const;
export type VideoType = (typeof VIDEO_TYPES)[number];

// ---------- Moderatsiya va huquqlar ----------
export const MODERATION_TARGET_TYPES = [
  'track',
  'album',
  'video',
  'ringtone',
  'lyrics',
  'comment',
  'artist',
  'label',
  'user',
  'playlist',
  'ad_creative',
  'artist_claim',
  'partner_application',
  'track_revision',
  'album_revision',
] as const;
export type ModerationTargetType = (typeof MODERATION_TARGET_TYPES)[number];

export const MODERATION_STATUSES = [
  'pending',
  'in_review',
  'approved',
  'rejected',
  'changes_requested',
  'escalated',
  'cancelled',
] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

export const MODERATION_ACTIONS = [
  'approve',
  'reject',
  'request_changes',
  'escalate',
  'takedown',
  'restore',
  'assign',
  'comment',
] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export const REPORT_REASONS = [
  'spam',
  'abuse',
  'hate',
  'sexual',
  'violence',
  'copyright',
  'wrong_metadata',
  'explicit_unmarked',
  'impersonation',
  'poor_quality',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ['open', 'in_review', 'resolved', 'dismissed'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const COPYRIGHT_CLAIM_STATUSES = [
  'submitted',
  'in_review',
  'accepted',
  'rejected',
  'disputed',
  'reinstated',
  'withdrawn',
] as const;
export type CopyrightClaimStatus = (typeof COPYRIGHT_CLAIM_STATUSES)[number];

export const DISPUTE_STATUSES = ['open', 'in_review', 'upheld', 'rejected', 'withdrawn'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const FRAUD_TARGET_TYPES = [
  'play_event',
  'user',
  'device',
  'track',
  'artist',
  'ip',
] as const;
export type FraudTargetType = (typeof FRAUD_TARGET_TYPES)[number];

export const FRAUD_FLAG_STATUSES = ['open', 'confirmed', 'dismissed'] as const;
export type FraudFlagStatus = (typeof FRAUD_FLAG_STATUSES)[number];

// ---------- Kutubxona va ijtimoiy ----------
export const PLAYLIST_VISIBILITIES = ['public', 'unlisted', 'private'] as const;
export type PlaylistVisibility = (typeof PLAYLIST_VISIBILITIES)[number];

export const PLAYLIST_KINDS = ['user', 'editorial', 'system'] as const;
export type PlaylistKind = (typeof PLAYLIST_KINDS)[number];

export const DOWNLOAD_STATUSES = ['pending', 'active', 'expired', 'revoked'] as const;
export type DownloadStatus = (typeof DOWNLOAD_STATUSES)[number];

export const COMMENT_STATUSES = ['published', 'pending', 'hidden', 'removed'] as const;
export type CommentStatus = (typeof COMMENT_STATUSES)[number];

export const SHARE_TARGET_TYPES = [
  'track',
  'album',
  'playlist',
  'artist',
  'video',
  'profile',
] as const;
export type ShareTargetType = (typeof SHARE_TARGET_TYPES)[number];

export const SHARE_CHANNELS = [
  'telegram',
  'instagram_stories',
  'whatsapp',
  'facebook',
  'x',
  'copy_link',
  'native',
  'other',
] as const;
export type ShareChannel = (typeof SHARE_CHANNELS)[number];

export const NOTIFICATION_TYPES = [
  'new_release',
  'comment_reply',
  'comment_like',
  'new_follower',
  'moderation_result',
  'contract_required',
  'label_invitation',
  'subscription',
  'payment',
  'payout',
  'royalty_statement',
  'artist_weekly',
  'support',
  'system',
  'marketing',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_CHANNELS = [
  'in_app',
  'push',
  'email',
  'sms',
  'web_push',
  'telegram',
] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const DELIVERY_STATUSES = ['pending', 'sent', 'delivered', 'failed', 'skipped'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const PUSH_PROVIDERS = ['fcm', 'apns', 'expo', 'web_push'] as const;
export type PushProvider = (typeof PUSH_PROVIDERS)[number];

export const CAMPAIGN_STATUSES = [
  'draft',
  'scheduled',
  'sending',
  'sent',
  'cancelled',
  'failed',
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

// ---------- Kontent boshqaruvi (admin) ----------
export const CHART_PERIODS = ['daily', 'weekly', 'monthly'] as const;
export type ChartPeriod = (typeof CHART_PERIODS)[number];

export const HOME_SECTION_TYPES = [
  'hero_banner',
  'premieres',
  'trending',
  'new_releases',
  'recommendations',
  'editorial_playlists',
  'charts',
  'genres',
  'moods',
  'artists',
  'videos',
  'custom',
] as const;
export type HomeSectionType = (typeof HOME_SECTION_TYPES)[number];

export const FEATURED_TARGET_TYPES = ['track', 'album', 'video', 'playlist', 'artist'] as const;
export type FeaturedTargetType = (typeof FEATURED_TARGET_TYPES)[number];

export const PUBLISH_STATUSES = ['draft', 'scheduled', 'published', 'archived'] as const;
export type PublishStatus = (typeof PUBLISH_STATUSES)[number];

export const IMPORT_JOB_TYPES = [
  'tracks',
  'albums',
  'artists',
  'users',
  'isrc_upc',
  'other',
] as const;
export type ImportJobType = (typeof IMPORT_JOB_TYPES)[number];

export const JOB_STATUSES = ['pending', 'running', 'completed', 'failed', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const IMPORT_ROW_STATUSES = ['pending', 'success', 'failed', 'skipped'] as const;
export type ImportRowStatus = (typeof IMPORT_ROW_STATUSES)[number];

export const MERGE_ENTITY_TYPES = ['artist', 'album', 'track', 'user', 'label', 'genre'] as const;
export type MergeEntityType = (typeof MERGE_ENTITY_TYPES)[number];

export const APPROVAL_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'expired',
  'executed',
  'failed',
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const TICKET_STATUSES = [
  'open',
  'pending_user',
  'pending_staff',
  'resolved',
  'closed',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_CATEGORIES = [
  'account',
  'payment',
  'subscription',
  'content',
  'copyright',
  'artist',
  'label',
  'technical',
  'other',
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

// ---------- Shartnomalar ----------
export const CONTRACT_AUDIENCES = ['artist', 'label', 'listener', 'advertiser'] as const;
export type ContractAudience = (typeof CONTRACT_AUDIENCES)[number];

export const CONTRACT_VERSION_STATUSES = ['draft', 'published', 'retired'] as const;
export type ContractVersionStatus = (typeof CONTRACT_VERSION_STATUSES)[number];

/** Imzo usuli. `e_imzo` — keyingi bosqich (davlat ERI). */
export const SIGNATURE_METHODS = ['sms_otp', 'checkbox', 'e_imzo', 'manual_upload'] as const;
export type SignatureMethod = (typeof SIGNATURE_METHODS)[number];

// ---------- Obuna va to'lovlar ----------
export const BILLING_PERIODS = ['day', 'week', 'month', 'year'] as const;
export type BillingPeriod = (typeof BILLING_PERIODS)[number];

export const SUBSCRIPTION_STATUSES = [
  'pending',
  'trialing',
  'active',
  'past_due',
  'paused',
  'canceled',
  'expired',
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const SUBSCRIPTION_MEMBER_ROLES = ['owner', 'member'] as const;
export type SubscriptionMemberRole = (typeof SUBSCRIPTION_MEMBER_ROLES)[number];

export const SUBSCRIPTION_MEMBER_STATUSES = ['invited', 'active', 'removed', 'left'] as const;
export type SubscriptionMemberStatus = (typeof SUBSCRIPTION_MEMBER_STATUSES)[number];

/** To'lov provayderlari + do'konlar va ichki manbalar (promo, admin). */
export const BILLING_PROVIDERS = [
  ...PAYMENT_PROVIDERS,
  'app_store',
  'google_play',
  'promo',
  'manual',
] as const;
export type BillingProvider = (typeof BILLING_PROVIDERS)[number];

export const PAYMENT_STATUSES = [
  'pending',
  'processing',
  'succeeded',
  'failed',
  'canceled',
  'refunded',
  'partially_refunded',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_PURPOSES = ['subscription', 'ad_campaign', 'other', 'presale'] as const;
export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];

export const PAYMENT_METHOD_TYPES = ['card', 'wallet'] as const;
export type PaymentMethodType = (typeof PAYMENT_METHOD_TYPES)[number];

export const CARD_BRANDS = [
  'uzcard',
  'humo',
  'visa',
  'mastercard',
  'unionpay',
  'mir',
  'other',
] as const;
export type CardBrand = (typeof CARD_BRANDS)[number];

export const PAYMENT_METHOD_STATUSES = ['active', 'expired', 'removed'] as const;
export type PaymentMethodStatus = (typeof PAYMENT_METHOD_STATUSES)[number];

export const REFUND_STATUSES = ['pending', 'succeeded', 'failed', 'canceled'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export const FISCAL_RECEIPT_STATUSES = ['pending', 'issued', 'failed', 'canceled'] as const;
export type FiscalReceiptStatus = (typeof FISCAL_RECEIPT_STATUSES)[number];

export const FISCAL_RECEIPT_TYPES = ['sale', 'refund'] as const;
export type FiscalReceiptType = (typeof FISCAL_RECEIPT_TYPES)[number];

export const PROMO_CODE_TYPES = ['percent_off', 'amount_off', 'trial_days', 'free_period'] as const;
export type PromoCodeType = (typeof PROMO_CODE_TYPES)[number];

export const VERIFICATION_STATUSES = ['pending', 'approved', 'rejected', 'expired'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

// ---------- Reklama ----------
export const ADVERTISER_MEMBER_ROLES = ['owner', 'manager', 'viewer'] as const;
export type AdvertiserMemberRole = (typeof ADVERTISER_MEMBER_ROLES)[number];

export const AD_CAMPAIGN_STATUSES = [
  'draft',
  'pending_review',
  'scheduled',
  'active',
  'paused',
  'completed',
  'rejected',
  'archived',
] as const;
export type AdCampaignStatus = (typeof AD_CAMPAIGN_STATUSES)[number];

export const AD_FORMATS = ['banner', 'video', 'player_cover', 'audio'] as const;
export type AdFormat = (typeof AD_FORMATS)[number];

export const AD_PLACEMENTS = [
  'home_banner',
  'sidebar_banner',
  'between_tracks',
  'on_skip',
  'player_cover',
  'video_preroll',
] as const;
export type AdPlacement = (typeof AD_PLACEMENTS)[number];

export const AD_PRICING_MODELS = ['cpm', 'cpc', 'cpv', 'flat'] as const;
export type AdPricingModel = (typeof AD_PRICING_MODELS)[number];

export const AD_CREATIVE_STATUSES = [
  'draft',
  'in_review',
  'approved',
  'rejected',
  'archived',
] as const;
export type AdCreativeStatus = (typeof AD_CREATIVE_STATUSES)[number];

// ---------- Royalti ----------
export const ROYALTY_PERIOD_STATUSES = [
  'open',
  'calculating',
  'calculated',
  'approved',
  'closed',
] as const;
export type RoyaltyPeriodStatus = (typeof ROYALTY_PERIOD_STATUSES)[number];

export const REVENUE_SOURCES = ['subscriptions', 'ads', 'other', 'adjustment'] as const;
export type RevenueSource = (typeof REVENUE_SOURCES)[number];

export const ROYALTY_STATEMENT_STATUSES = ['draft', 'final', 'void'] as const;
export type RoyaltyStatementStatus = (typeof ROYALTY_STATEMENT_STATUSES)[number];

export const LEDGER_ENTRY_TYPES = [
  'royalty',
  'royalty_hold',
  'royalty_release',
  'royalty_hold_forfeit',
  'payout_hold',
  'payout_hold_reversal',
  'payout',
  'payout_reversal',
  'adjustment',
  'fee',
  'tax_withholding',
] as const;
export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];

/** Royalti hisob run'i holati. */
export const ROYALTY_RUN_STATUSES = [
  'running',
  'completed',
  'failed',
  'approved',
  'superseded',
] as const;
export type RoyaltyRunStatus = (typeof ROYALTY_RUN_STATUSES)[number];

/** Tasdiqlangan kontent tahriri (revision) holati. */
export const REVISION_STATUSES = [
  'draft',
  'pending_review',
  'approved',
  'rejected',
  'applied',
  'superseded',
] as const;
export type RevisionStatus = (typeof REVISION_STATUSES)[number];

/** Hudud ro'yxati rejimi (release_availability). */
export const AVAILABILITY_MODES = ['include', 'exclude'] as const;
export type AvailabilityMode = (typeof AVAILABILITY_MODES)[number];

/** slug_redirects ob'ekt turlari. */
export const SLUG_ENTITY_TYPES = [
  'artist',
  'label',
  'album',
  'track',
  'video',
  'playlist',
] as const;
export type SlugEntityType = (typeof SLUG_ENTITY_TYPES)[number];

export const PAYOUT_ACCOUNT_TYPES = ['bank_account', 'card'] as const;
export type PayoutAccountType = (typeof PAYOUT_ACCOUNT_TYPES)[number];

export const PAYOUT_ACCOUNT_STATUSES = [
  'pending_verification',
  'verified',
  'rejected',
  'disabled',
] as const;
export type PayoutAccountStatus = (typeof PAYOUT_ACCOUNT_STATUSES)[number];

export const PAYOUT_REQUEST_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'processing',
  'paid',
  'failed',
  'canceled',
] as const;
export type PayoutRequestStatus = (typeof PAYOUT_REQUEST_STATUSES)[number];

export const PAYOUT_STATUSES = ['processing', 'paid', 'failed', 'reversed'] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

// ---------- Tizim ----------
export const APP_PLATFORMS = ['ios', 'android', 'web', 'desktop'] as const;
export type AppPlatform = (typeof APP_PLATFORMS)[number];
