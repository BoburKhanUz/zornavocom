-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- uuidv7(): play_events.id uchun DB default (PostgreSQL 18'da o'rnatilgan funksiya bor; 16'da shu).
-- Qo'lda qo'shilgan: jadval yaratilishidan oldin mavjud bo'lishi kerak.
CREATE OR REPLACE FUNCTION uuidv7() RETURNS uuid LANGUAGE plpgsql VOLATILE PARALLEL SAFE AS $$
DECLARE
  u  bytea := uuid_send(gen_random_uuid());
  ts bytea := substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3 FOR 6);
BEGIN
  u := overlay(u PLACING ts FROM 1 FOR 6);
  u := set_byte(u, 6, (get_byte(u, 6) & 15) | 112);
  u := set_byte(u, 8, (get_byte(u, 8) & 63) | 128);
  RETURN encode(u, 'hex')::uuid;
END $$;

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('listener', 'artist', 'label_member', 'staff');

-- CreateEnum
CREATE TYPE "LabelMemberRole" AS ENUM ('owner', 'manager', 'viewer');

-- CreateEnum
CREATE TYPE "AuthProvider" AS ENUM ('phone', 'email', 'google', 'telegram', 'apple');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('draft', 'processing', 'in_review', 'rejected', 'scheduled', 'published', 'taken_down');

-- CreateEnum
CREATE TYPE "ReleaseType" AS ENUM ('single', 'ep', 'album', 'compilation');

-- CreateEnum
CREATE TYPE "AudioQuality" AS ENUM ('low', 'normal', 'high', 'lossless');

-- CreateEnum
CREATE TYPE "PlaySource" AS ENUM ('search', 'recommendation', 'playlist', 'album', 'artist', 'radio', 'chart', 'library', 'share', 'other');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('active', 'blocked', 'pending_deletion', 'deleted');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('male', 'female', 'other', 'undisclosed');

-- CreateEnum
CREATE TYPE "DevicePlatform" AS ENUM ('web', 'ios', 'android', 'desktop', 'tv', 'car', 'other');

-- CreateEnum
CREATE TYPE "SessionRevokeReason" AS ENUM ('logout', 'user_revoked', 'admin_revoked', 'reuse_detected', 'password_changed', 'expired', 'account_blocked');

-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('login', 'link_phone', 'change_phone', 'contract_sign', 'step_up', 'payout_confirm');

-- CreateEnum
CREATE TYPE "MfaFactorType" AS ENUM ('totp', 'sms');

-- CreateEnum
CREATE TYPE "SmsStatus" AS ENUM ('pending', 'sent', 'delivered', 'failed');

-- CreateEnum
CREATE TYPE "BanScope" AS ENUM ('full', 'comments', 'uploads', 'payments');

-- CreateEnum
CREATE TYPE "DataRequestType" AS ENUM ('export', 'delete');

-- CreateEnum
CREATE TYPE "DataRequestStatus" AS ENUM ('pending', 'processing', 'completed', 'rejected', 'cancelled');

-- CreateEnum
CREATE TYPE "ArtistMemberRole" AS ENUM ('owner', 'manager');

-- CreateEnum
CREATE TYPE "PartnerStatus" AS ENUM ('pending', 'active', 'suspended');

-- CreateEnum
CREATE TYPE "PartnerKind" AS ENUM ('artist', 'label');

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('draft', 'submitted', 'in_review', 'needs_changes', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "ClaimStatus" AS ENUM ('pending', 'approved', 'rejected', 'cancelled');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('pending', 'accepted', 'declined', 'revoked', 'expired');

-- CreateEnum
CREATE TYPE "LabelInvitationType" AS ENUM ('member', 'artist');

-- CreateEnum
CREATE TYPE "LabelArtistStatus" AS ENUM ('active', 'ended');

-- CreateEnum
CREATE TYPE "RightsHolderType" AS ENUM ('artist', 'label');

-- CreateEnum
CREATE TYPE "TrackArtistRole" AS ENUM ('primary', 'featured', 'remixer');

-- CreateEnum
CREATE TYPE "CreditRole" AS ENUM ('performer', 'vocalist', 'featured', 'lyricist', 'composer', 'producer', 'arranger', 'mixing_engineer', 'mastering_engineer', 'remixer', 'musician', 'other');

-- CreateEnum
CREATE TYPE "TakedownReason" AS ENUM ('copyright', 'rights_holder_request', 'label_request', 'legal', 'policy_violation', 'quality', 'other');

-- CreateEnum
CREATE TYPE "MediaAssetKind" AS ENUM ('audio_original', 'audio_stream', 'audio_preview', 'audio_ringtone', 'image_original', 'image_variant', 'video_original', 'video_stream', 'video_thumbnail', 'waveform', 'document');

-- CreateEnum
CREATE TYPE "MediaUsage" AS ENUM ('track_audio', 'cover', 'avatar', 'banner', 'logo', 'video', 'ringtone', 'lyrics', 'contract', 'application_document', 'claim_evidence', 'ad_creative', 'genre_icon', 'playlist_cover', 'cms', 'import', 'data_export', 'other');

-- CreateEnum
CREATE TYPE "MediaAssetStatus" AS ENUM ('pending_upload', 'uploaded', 'processing', 'ready', 'failed', 'deleted');

-- CreateEnum
CREATE TYPE "VideoQuality" AS ENUM ('p240', 'p360', 'p480', 'p720', 'p1080', 'p1440', 'p2160');

-- CreateEnum
CREATE TYPE "VideoSource" AS ENUM ('upload', 'youtube');

-- CreateEnum
CREATE TYPE "VideoType" AS ENUM ('music_video', 'lyric_video', 'live', 'behind_the_scenes', 'visualizer', 'other');

-- CreateEnum
CREATE TYPE "ModerationTargetType" AS ENUM ('track', 'album', 'video', 'ringtone', 'lyrics', 'comment', 'artist', 'label', 'user', 'playlist', 'ad_creative', 'artist_claim', 'partner_application', 'track_revision', 'album_revision');

-- CreateEnum
CREATE TYPE "ModerationStatus" AS ENUM ('pending', 'in_review', 'approved', 'rejected', 'changes_requested', 'escalated', 'cancelled');

-- CreateEnum
CREATE TYPE "ModerationAction" AS ENUM ('approve', 'reject', 'request_changes', 'escalate', 'takedown', 'restore', 'assign', 'comment');

-- CreateEnum
CREATE TYPE "ReportReason" AS ENUM ('spam', 'abuse', 'hate', 'sexual', 'violence', 'copyright', 'wrong_metadata', 'explicit_unmarked', 'impersonation', 'poor_quality', 'other');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('open', 'in_review', 'resolved', 'dismissed');

-- CreateEnum
CREATE TYPE "CopyrightClaimStatus" AS ENUM ('submitted', 'in_review', 'accepted', 'rejected', 'disputed', 'reinstated', 'withdrawn');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('open', 'in_review', 'upheld', 'rejected', 'withdrawn');

-- CreateEnum
CREATE TYPE "FraudTargetType" AS ENUM ('play_event', 'user', 'device', 'track', 'artist', 'ip');

-- CreateEnum
CREATE TYPE "FraudFlagStatus" AS ENUM ('open', 'confirmed', 'dismissed');

-- CreateEnum
CREATE TYPE "PlaylistVisibility" AS ENUM ('public', 'unlisted', 'private');

-- CreateEnum
CREATE TYPE "PlaylistKind" AS ENUM ('user', 'editorial', 'system');

-- CreateEnum
CREATE TYPE "DownloadStatus" AS ENUM ('pending', 'active', 'expired', 'revoked');

-- CreateEnum
CREATE TYPE "CommentStatus" AS ENUM ('published', 'pending', 'hidden', 'removed');

-- CreateEnum
CREATE TYPE "ShareTargetType" AS ENUM ('track', 'album', 'playlist', 'artist', 'video', 'profile');

-- CreateEnum
CREATE TYPE "ShareChannel" AS ENUM ('telegram', 'instagram_stories', 'whatsapp', 'facebook', 'x', 'copy_link', 'native', 'other');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('new_release', 'comment_reply', 'comment_like', 'new_follower', 'moderation_result', 'contract_required', 'label_invitation', 'subscription', 'payment', 'payout', 'royalty_statement', 'support', 'system', 'marketing');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('in_app', 'push', 'email', 'sms', 'web_push');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('pending', 'sent', 'delivered', 'failed', 'skipped');

-- CreateEnum
CREATE TYPE "PushProvider" AS ENUM ('fcm', 'apns', 'expo', 'web_push');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('draft', 'scheduled', 'sending', 'sent', 'cancelled', 'failed');

-- CreateEnum
CREATE TYPE "ChartPeriod" AS ENUM ('daily', 'weekly', 'monthly');

-- CreateEnum
CREATE TYPE "HomeSectionType" AS ENUM ('hero_banner', 'premieres', 'trending', 'new_releases', 'recommendations', 'editorial_playlists', 'charts', 'genres', 'moods', 'artists', 'videos', 'custom');

-- CreateEnum
CREATE TYPE "FeaturedTargetType" AS ENUM ('track', 'album', 'video', 'playlist', 'artist');

-- CreateEnum
CREATE TYPE "PublishStatus" AS ENUM ('draft', 'scheduled', 'published', 'archived');

-- CreateEnum
CREATE TYPE "ImportJobType" AS ENUM ('tracks', 'albums', 'artists', 'users', 'isrc_upc', 'other');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('pending', 'running', 'completed', 'failed', 'cancelled');

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('pending', 'success', 'failed', 'skipped');

-- CreateEnum
CREATE TYPE "MergeEntityType" AS ENUM ('artist', 'album', 'track', 'user', 'label', 'genre');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('pending', 'approved', 'rejected', 'expired', 'executed', 'failed');

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('open', 'pending_user', 'pending_staff', 'resolved', 'closed');

-- CreateEnum
CREATE TYPE "TicketPriority" AS ENUM ('low', 'normal', 'high', 'urgent');

-- CreateEnum
CREATE TYPE "TicketCategory" AS ENUM ('account', 'payment', 'subscription', 'content', 'copyright', 'artist', 'label', 'technical', 'other');

-- CreateEnum
CREATE TYPE "ContractAudience" AS ENUM ('artist', 'label', 'listener', 'advertiser');

-- CreateEnum
CREATE TYPE "ContractVersionStatus" AS ENUM ('draft', 'published', 'retired');

-- CreateEnum
CREATE TYPE "SignatureMethod" AS ENUM ('sms_otp', 'checkbox', 'e_imzo', 'manual_upload');

-- CreateEnum
CREATE TYPE "BillingPeriod" AS ENUM ('day', 'week', 'month', 'year');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('pending', 'trialing', 'active', 'past_due', 'paused', 'canceled', 'expired');

-- CreateEnum
CREATE TYPE "SubscriptionMemberRole" AS ENUM ('owner', 'member');

-- CreateEnum
CREATE TYPE "SubscriptionMemberStatus" AS ENUM ('invited', 'active', 'removed', 'left');

-- CreateEnum
CREATE TYPE "BillingProvider" AS ENUM ('click', 'payme', 'uzum', 'card', 'app_store', 'google_play', 'promo', 'manual');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('pending', 'processing', 'succeeded', 'failed', 'canceled', 'refunded', 'partially_refunded');

-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('subscription', 'ad_campaign', 'other');

-- CreateEnum
CREATE TYPE "PaymentMethodType" AS ENUM ('card', 'wallet');

-- CreateEnum
CREATE TYPE "CardBrand" AS ENUM ('uzcard', 'humo', 'visa', 'mastercard', 'unionpay', 'mir', 'other');

-- CreateEnum
CREATE TYPE "PaymentMethodStatus" AS ENUM ('active', 'expired', 'removed');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('pending', 'succeeded', 'failed', 'canceled');

-- CreateEnum
CREATE TYPE "FiscalReceiptStatus" AS ENUM ('pending', 'issued', 'failed', 'canceled');

-- CreateEnum
CREATE TYPE "FiscalReceiptType" AS ENUM ('sale', 'refund');

-- CreateEnum
CREATE TYPE "PromoCodeType" AS ENUM ('percent_off', 'amount_off', 'trial_days', 'free_period');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('pending', 'approved', 'rejected', 'expired');

-- CreateEnum
CREATE TYPE "AdvertiserMemberRole" AS ENUM ('owner', 'manager', 'viewer');

-- CreateEnum
CREATE TYPE "AdCampaignStatus" AS ENUM ('draft', 'pending_review', 'scheduled', 'active', 'paused', 'completed', 'rejected', 'archived');

-- CreateEnum
CREATE TYPE "AdFormat" AS ENUM ('banner', 'video', 'player_cover', 'audio');

-- CreateEnum
CREATE TYPE "AdPlacement" AS ENUM ('home_banner', 'sidebar_banner', 'between_tracks', 'on_skip', 'player_cover', 'video_preroll');

-- CreateEnum
CREATE TYPE "AdPricingModel" AS ENUM ('cpm', 'cpc', 'cpv', 'flat');

-- CreateEnum
CREATE TYPE "AdCreativeStatus" AS ENUM ('draft', 'in_review', 'approved', 'rejected', 'archived');

-- CreateEnum
CREATE TYPE "RoyaltyPeriodStatus" AS ENUM ('open', 'calculating', 'calculated', 'approved', 'closed');

-- CreateEnum
CREATE TYPE "RevenueSource" AS ENUM ('subscriptions', 'ads', 'other', 'adjustment');

-- CreateEnum
CREATE TYPE "RoyaltyStatementStatus" AS ENUM ('draft', 'final', 'void');

-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM ('royalty', 'royalty_hold', 'royalty_release', 'royalty_hold_forfeit', 'payout_hold', 'payout_hold_reversal', 'payout', 'payout_reversal', 'adjustment', 'fee', 'tax_withholding');

-- CreateEnum
CREATE TYPE "RoyaltyRunStatus" AS ENUM ('running', 'completed', 'failed', 'approved', 'superseded');

-- CreateEnum
CREATE TYPE "RevisionStatus" AS ENUM ('draft', 'pending_review', 'approved', 'rejected', 'applied', 'superseded');

-- CreateEnum
CREATE TYPE "AvailabilityMode" AS ENUM ('include', 'exclude');

-- CreateEnum
CREATE TYPE "SlugEntityType" AS ENUM ('artist', 'label', 'album', 'track', 'video', 'playlist');

-- CreateEnum
CREATE TYPE "PayoutAccountType" AS ENUM ('bank_account', 'card');

-- CreateEnum
CREATE TYPE "PayoutAccountStatus" AS ENUM ('pending_verification', 'verified', 'rejected', 'disabled');

-- CreateEnum
CREATE TYPE "PayoutRequestStatus" AS ENUM ('pending', 'approved', 'rejected', 'processing', 'paid', 'failed', 'canceled');

-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('processing', 'paid', 'failed', 'reversed');

-- CreateEnum
CREATE TYPE "AppPlatform" AS ENUM ('ios', 'android', 'web', 'desktop');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "display_name" VARCHAR(80) NOT NULL,
    "username" VARCHAR(32),
    "phone" VARCHAR(20),
    "phone_verified_at" TIMESTAMPTZ(3),
    "email" VARCHAR(254),
    "email_verified_at" TIMESTAMPTZ(3),
    "avatar_asset_id" UUID,
    "bio" VARCHAR(500),
    "birth_date" DATE,
    "gender" "Gender",
    "country_code" CHAR(2),
    "city" VARCHAR(100),
    "locale" VARCHAR(8) NOT NULL DEFAULT 'uz-Latn',
    "hide_explicit" BOOLEAN NOT NULL DEFAULT false,
    "status" "UserStatus" NOT NULL DEFAULT 'active',
    "preferences" JSONB,
    "premium_until" TIMESTAMPTZ(3),
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "last_active_at" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "locked_until" TIMESTAMPTZ(3),
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "history_cleared_at" TIMESTAMPTZ(3),
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_identities" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "AuthProvider" NOT NULL,
    "provider_user_id" VARCHAR(255) NOT NULL,
    "email" VARCHAR(254),
    "password_hash" VARCHAR(255),
    "password_updated_at" TIMESTAMPTZ(3),
    "verified_at" TIMESTAMPTZ(3),
    "profile" JSONB,
    "last_login_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "auth_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID,
    "refresh_token_hash" VARCHAR(128) NOT NULL,
    "generation" INTEGER NOT NULL DEFAULT 0,
    "transport" VARCHAR(16) NOT NULL DEFAULT 'bearer',
    "ip" INET,
    "user_agent" VARCHAR(512),
    "device_name" VARCHAR(120),
    "platform" "DevicePlatform",
    "country_code" CHAR(2),
    "city" VARCHAR(100),
    "impersonation_id" UUID,
    "mfa_verified_at" TIMESTAMPTZ(3),
    "reauthenticated_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoke_reason" "SessionRevokeReason",
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "install_id" VARCHAR(128) NOT NULL,
    "platform" "DevicePlatform" NOT NULL,
    "name" VARCHAR(120),
    "model" VARCHAR(120),
    "os_version" VARCHAR(40),
    "app_version" VARCHAR(40),
    "last_ip" INET,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "blocked_at" TIMESTAMPTZ(3),
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "granted_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mfa_factors" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "MfaFactorType" NOT NULL,
    "label" VARCHAR(80),
    "secret_enc" TEXT,
    "verified_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "last_used_step" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mfa_factors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mfa_recovery_codes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "code_hash" VARCHAR(255) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mfa_recovery_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_codes" (
    "id" UUID NOT NULL,
    "target" VARCHAR(254) NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "user_id" UUID,
    "code_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "consumed_at" TIMESTAMPTZ(3),
    "ip" INET,
    "user_agent" VARCHAR(512),
    "device_install_id" VARCHAR(128),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_logs" (
    "id" UUID NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "provider" VARCHAR(32) NOT NULL,
    "purpose" VARCHAR(32) NOT NULL,
    "status" "SmsStatus" NOT NULL DEFAULT 'pending',
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "otp_code_id" UUID,
    "message_preview" VARCHAR(500),
    "provider_message_id" VARCHAR(128),
    "error_message" TEXT,
    "response_payload" JSONB,
    "cost_minor" BIGINT,
    "currency" CHAR(3),
    "duration_ms" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sms_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_bans" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "scope" "BanScope" NOT NULL DEFAULT 'full',
    "reason" TEXT NOT NULL,
    "until" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "lifted_at" TIMESTAMPTZ(3),
    "lifted_by_id" UUID,
    "lift_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_bans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "type" "DataRequestType" NOT NULL,
    "status" "DataRequestStatus" NOT NULL DEFAULT 'pending',
    "reason" TEXT,
    "result_asset_id" UUID,
    "processed_by_id" UUID,
    "processed_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "data_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "code" VARCHAR(100) NOT NULL,
    "group" VARCHAR(50) NOT NULL,
    "description" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_roles" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(255),
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "grants_all" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "admin_role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("admin_role_id","permission_id")
);

-- CreateTable
CREATE TABLE "admin_role_assignments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "admin_role_id" UUID NOT NULL,
    "granted_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_login_history" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "identifier" VARCHAR(254),
    "success" BOOLEAN NOT NULL,
    "fail_reason" VARCHAR(64),
    "mfa_used" BOOLEAN NOT NULL DEFAULT false,
    "ip" INET,
    "user_agent" VARCHAR(512),
    "country_code" CHAR(2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_login_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ip_allowlist" (
    "id" UUID NOT NULL,
    "cidr" INET NOT NULL,
    "scope" VARCHAR(32) NOT NULL DEFAULT 'admin',
    "label" VARCHAR(120),
    "created_by_id" UUID,
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ip_allowlist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "impersonation_sessions" (
    "id" UUID NOT NULL,
    "admin_user_id" UUID NOT NULL,
    "target_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "read_only" BOOLEAN NOT NULL DEFAULT true,
    "approval_request_id" UUID,
    "ip" INET,
    "user_agent" VARCHAR(512),
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),

    CONSTRAINT "impersonation_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" UUID NOT NULL,
    "action_type" VARCHAR(100) NOT NULL,
    "entity_type" VARCHAR(64),
    "entity_id" VARCHAR(128),
    "payload" JSONB NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'pending',
    "requested_by_id" UUID NOT NULL,
    "request_reason" TEXT,
    "approved_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    "executed_at" TIMESTAMPTZ(3),
    "execution_error" TEXT,
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artists" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "name_i18n" JSONB,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "bio" TEXT,
    "bio_i18n" JSONB,
    "avatar_asset_id" UUID,
    "banner_asset_id" UUID,
    "country_code" CHAR(2),
    "city" VARCHAR(100),
    "is_group" BOOLEAN NOT NULL DEFAULT false,
    "status" "PartnerStatus" NOT NULL DEFAULT 'active',
    "verified_at" TIMESTAMPTZ(3),
    "auto_approve" BOOLEAN NOT NULL DEFAULT false,
    "is_claimable" BOOLEAN NOT NULL DEFAULT false,
    "social_links" JSONB,
    "follower_count" INTEGER NOT NULL DEFAULT 0,
    "monthly_listeners" INTEGER NOT NULL DEFAULT 0,
    "play_count" BIGINT NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "artists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artist_members" (
    "id" UUID NOT NULL,
    "artist_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "ArtistMemberRole" NOT NULL DEFAULT 'owner',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "artist_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artist_events" (
    "id" UUID NOT NULL,
    "artist_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "venue" VARCHAR(200),
    "city" VARCHAR(100),
    "country_code" CHAR(2),
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ticket_url" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "artist_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labels" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "legal_name" VARCHAR(255),
    "tax_id" VARCHAR(20),
    "description" TEXT,
    "logo_asset_id" UUID,
    "banner_asset_id" UUID,
    "website" VARCHAR(255),
    "contact_email" VARCHAR(254),
    "contact_phone" VARCHAR(20),
    "country_code" CHAR(2),
    "status" "PartnerStatus" NOT NULL DEFAULT 'pending',
    "verified_at" TIMESTAMPTZ(3),
    "auto_approve" BOOLEAN NOT NULL DEFAULT false,
    "social_links" JSONB,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "labels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "label_members" (
    "id" UUID NOT NULL,
    "label_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "LabelMemberRole" NOT NULL,
    "invited_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "label_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "label_artists" (
    "id" UUID NOT NULL,
    "label_id" UUID NOT NULL,
    "artist_id" UUID NOT NULL,
    "status" "LabelArtistStatus" NOT NULL DEFAULT 'active',
    "can_upload" BOOLEAN NOT NULL DEFAULT true,
    "can_edit_profile" BOOLEAN NOT NULL DEFAULT true,
    "can_view_revenue" BOOLEAN NOT NULL DEFAULT false,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),
    "ended_reason" VARCHAR(255),
    "invitation_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "label_artists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "label_invitations" (
    "id" UUID NOT NULL,
    "label_id" UUID NOT NULL,
    "type" "LabelInvitationType" NOT NULL,
    "member_role" "LabelMemberRole",
    "artist_id" UUID,
    "phone" VARCHAR(20),
    "email" VARCHAR(254),
    "token_hash" VARCHAR(128) NOT NULL,
    "permissions" JSONB,
    "message" VARCHAR(1000),
    "status" "InvitationStatus" NOT NULL DEFAULT 'pending',
    "invited_by_id" UUID NOT NULL,
    "accepted_by_user_id" UUID,
    "responded_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "label_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_applications" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "kind" "PartnerKind" NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'draft',
    "summary" JSONB,
    "payload_enc" TEXT NOT NULL,
    "document_asset_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "artist_id" UUID,
    "label_id" UUID,
    "submitted_at" TIMESTAMPTZ(3),
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "partner_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artist_profile_claims" (
    "id" UUID NOT NULL,
    "artist_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'pending',
    "message" TEXT,
    "evidence" JSONB,
    "document_asset_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "artist_profile_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "genres" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "name_i18n" JSONB NOT NULL,
    "parent_id" UUID,
    "color" VARCHAR(120),
    "icon_asset_id" UUID,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "genres_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moods" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "name_i18n" JSONB NOT NULL,
    "color" VARCHAR(120),
    "icon_asset_id" UUID,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "moods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "albums" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(160) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "title_i18n" JSONB,
    "type" "ReleaseType" NOT NULL,
    "status" "ContentStatus" NOT NULL DEFAULT 'draft',
    "upc" VARCHAR(14),
    "description" TEXT,
    "cover_asset_id" UUID,
    "genre_id" UUID,
    "language" VARCHAR(8),
    "explicit" BOOLEAN NOT NULL DEFAULT false,
    "release_date" DATE,
    "release_at" TIMESTAMPTZ(3),
    "early_access_at" TIMESTAMPTZ(3),
    "original_release_date" DATE,
    "copyright_line" VARCHAR(255),
    "phonographic_line" VARCHAR(255),
    "rights_holder_type" "RightsHolderType" NOT NULL,
    "owner_artist_id" UUID,
    "owner_label_id" UUID,
    "created_by_user_id" UUID,
    "submitted_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "taken_down_at" TIMESTAMPTZ(3),
    "takedown_reason" "TakedownReason",
    "takedown_note" TEXT,
    "track_count" INTEGER NOT NULL DEFAULT 0,
    "duration_sec" INTEGER NOT NULL DEFAULT 0,
    "like_count" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "albums_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "album_artists" (
    "album_id" UUID NOT NULL,
    "artist_id" UUID NOT NULL,
    "role" "TrackArtistRole" NOT NULL DEFAULT 'primary',
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "album_artists_pkey" PRIMARY KEY ("album_id","artist_id","role")
);

-- CreateTable
CREATE TABLE "tracks" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(160) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "title_i18n" JSONB,
    "version" VARCHAR(120),
    "original_track_id" UUID,
    "isrc" VARCHAR(12),
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "explicit" BOOLEAN NOT NULL DEFAULT false,
    "language" VARCHAR(8),
    "genre_id" UUID,
    "status" "ContentStatus" NOT NULL DEFAULT 'draft',
    "cover_asset_id" UUID,
    "audio_asset_id" UUID,
    "preview_start_ms" INTEGER,
    "bpm" INTEGER,
    "musical_key" VARCHAR(8),
    "release_at" TIMESTAMPTZ(3),
    "early_access_at" TIMESTAMPTZ(3),
    "rights_holder_type" "RightsHolderType" NOT NULL,
    "owner_artist_id" UUID,
    "owner_label_id" UUID,
    "uploaded_by_user_id" UUID,
    "submitted_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "taken_down_at" TIMESTAMPTZ(3),
    "takedown_reason" "TakedownReason",
    "takedown_note" TEXT,
    "comments_enabled" BOOLEAN NOT NULL DEFAULT true,
    "play_count" BIGINT NOT NULL DEFAULT 0,
    "like_count" INTEGER NOT NULL DEFAULT 0,
    "comment_count" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "tracks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "track_artists" (
    "track_id" UUID NOT NULL,
    "artist_id" UUID NOT NULL,
    "role" "TrackArtistRole" NOT NULL DEFAULT 'primary',
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "track_artists_pkey" PRIMARY KEY ("track_id","artist_id","role")
);

-- CreateTable
CREATE TABLE "track_credits" (
    "id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "role" "CreditRole" NOT NULL,
    "artist_id" UUID,
    "name" VARCHAR(200) NOT NULL,
    "external_ids" JSONB,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "track_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "track_rights_splits" (
    "id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "holder_type" "RightsHolderType" NOT NULL,
    "artist_id" UUID,
    "label_id" UUID,
    "share_bps" INTEGER NOT NULL,
    "valid_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_to" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "track_rights_splits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "release_tracks" (
    "album_id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "disc_number" INTEGER NOT NULL DEFAULT 1,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "release_tracks_pkey" PRIMARY KEY ("album_id","track_id")
);

-- CreateTable
CREATE TABLE "track_revisions" (
    "id" UUID NOT NULL,
    "entity_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "audio_asset_id" UUID,
    "cover_asset_id" UUID,
    "status" "RevisionStatus" NOT NULL DEFAULT 'draft',
    "moderation_item_id" UUID,
    "created_by_user_id" UUID,
    "applied_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "track_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "album_revisions" (
    "id" UUID NOT NULL,
    "entity_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "cover_asset_id" UUID,
    "status" "RevisionStatus" NOT NULL DEFAULT 'draft',
    "moderation_item_id" UUID,
    "created_by_user_id" UUID,
    "applied_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "album_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "release_availability" (
    "id" UUID NOT NULL,
    "album_id" UUID,
    "track_id" UUID,
    "mode" "AvailabilityMode" NOT NULL,
    "territories" CHAR(2)[],
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "release_availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "slug_redirects" (
    "id" UUID NOT NULL,
    "entity_type" "SlugEntityType" NOT NULL,
    "old_slug" VARCHAR(160) NOT NULL,
    "entity_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "slug_redirects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "track_moods" (
    "track_id" UUID NOT NULL,
    "mood_id" UUID NOT NULL,

    CONSTRAINT "track_moods_pkey" PRIMARY KEY ("track_id","mood_id")
);

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "parent_id" UUID,
    "kind" "MediaAssetKind" NOT NULL,
    "usage" "MediaUsage" NOT NULL,
    "status" "MediaAssetStatus" NOT NULL DEFAULT 'pending_upload',
    "bucket" VARCHAR(64) NOT NULL,
    "storage_key" VARCHAR(512) NOT NULL,
    "mime_type" VARCHAR(100),
    "size_bytes" BIGINT,
    "checksum_sha256" VARCHAR(64),
    "original_filename" VARCHAR(255),
    "duration_ms" INTEGER,
    "codec" VARCHAR(32),
    "container" VARCHAR(16),
    "bitrate_kbps" INTEGER,
    "sample_rate" INTEGER,
    "bit_depth" INTEGER,
    "channels" INTEGER,
    "audio_quality" "AudioQuality",
    "video_quality" "VideoQuality",
    "loudness_lufs" DECIMAL(6,2),
    "true_peak_db" DECIMAL(6,2),
    "waveform" JSONB,
    "fingerprint" TEXT,
    "fingerprint_hash" VARCHAR(64),
    "width" INTEGER,
    "height" INTEGER,
    "size_variant" INTEGER,
    "encryption_key_id" UUID,
    "validated_at" TIMESTAMPTZ(3),
    "error_message" TEXT,
    "uploaded_by_id" UUID,
    "owner_entity_type" VARCHAR(40),
    "owner_entity_id" UUID,
    "upload_expires_at" TIMESTAMPTZ(3),
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_encryption_keys" (
    "id" UUID NOT NULL,
    "key_enc" TEXT NOT NULL,
    "iv_hex" VARCHAR(32),
    "rotated_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_encryption_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audio_fingerprint_matches" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "matched_asset_id" UUID NOT NULL,
    "score" DECIMAL(5,4) NOT NULL,
    "offset_ms" INTEGER,
    "reviewed_by_id" UUID,
    "verdict" VARCHAR(32),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audio_fingerprint_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lyrics" (
    "id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "language" VARCHAR(8) NOT NULL,
    "plain_text" TEXT,
    "synced_lrc" TEXT,
    "synced_lines" JSONB,
    "status" "ContentStatus" NOT NULL DEFAULT 'draft',
    "source" VARCHAR(32),
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "lyrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "videos" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(160) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "type" "VideoType" NOT NULL DEFAULT 'music_video',
    "source" "VideoSource" NOT NULL,
    "track_id" UUID,
    "youtube_video_id" VARCHAR(20),
    "original_asset_id" UUID,
    "thumbnail_asset_id" UUID,
    "duration_ms" INTEGER,
    "explicit" BOOLEAN NOT NULL DEFAULT false,
    "status" "ContentStatus" NOT NULL DEFAULT 'draft',
    "rights_holder_type" "RightsHolderType" NOT NULL,
    "owner_artist_id" UUID,
    "owner_label_id" UUID,
    "uploaded_by_user_id" UUID,
    "release_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "taken_down_at" TIMESTAMPTZ(3),
    "takedown_reason" "TakedownReason",
    "view_count" BIGINT NOT NULL DEFAULT 0,
    "like_count" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "videos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_artists" (
    "video_id" UUID NOT NULL,
    "artist_id" UUID NOT NULL,
    "role" "TrackArtistRole" NOT NULL DEFAULT 'primary',
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "video_artists_pkey" PRIMARY KEY ("video_id","artist_id","role")
);

-- CreateTable
CREATE TABLE "ringtones" (
    "id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "track_id" UUID,
    "artist_id" UUID,
    "audio_asset_id" UUID,
    "start_ms" INTEGER,
    "duration_ms" INTEGER NOT NULL DEFAULT 30000,
    "status" "ContentStatus" NOT NULL DEFAULT 'draft',
    "download_count" INTEGER NOT NULL DEFAULT 0,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ringtones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ringtone_downloads" (
    "id" UUID NOT NULL,
    "ringtone_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ringtone_downloads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_items" (
    "id" UUID NOT NULL,
    "target_type" "ModerationTargetType" NOT NULL,
    "target_id" UUID NOT NULL,
    "status" "ModerationStatus" NOT NULL DEFAULT 'pending',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "auto_approved" BOOLEAN NOT NULL DEFAULT false,
    "snapshot" JSONB,
    "auto_checks" JSONB,
    "submitted_by_id" UUID,
    "artist_id" UUID,
    "label_id" UUID,
    "assigned_to_id" UUID,
    "sla_due_at" TIMESTAMPTZ(3),
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "moderation_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_decisions" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "moderator_id" UUID,
    "action" "ModerationAction" NOT NULL,
    "from_status" "ModerationStatus",
    "to_status" "ModerationStatus",
    "reason_id" UUID,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "moderation_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_reasons" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "label_i18n" JSONB NOT NULL,
    "target_types" "ModerationTargetType"[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "moderation_reasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "reporter_user_id" UUID,
    "target_type" "ModerationTargetType" NOT NULL,
    "target_id" UUID NOT NULL,
    "reason" "ReportReason" NOT NULL,
    "details" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'open',
    "moderation_item_id" UUID,
    "handled_by_id" UUID,
    "handled_at" TIMESTAMPTZ(3),
    "resolution_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copyright_claims" (
    "id" UUID NOT NULL,
    "claimant_user_id" UUID,
    "claimant_name" VARCHAR(200) NOT NULL,
    "claimant_organization" VARCHAR(255),
    "claimant_email" VARCHAR(254),
    "claimant_phone" VARCHAR(20),
    "target_type" "ModerationTargetType" NOT NULL,
    "target_id" UUID NOT NULL,
    "original_work" TEXT,
    "description" TEXT NOT NULL,
    "evidence_asset_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "declaration_accepted" BOOLEAN NOT NULL DEFAULT false,
    "status" "CopyrightClaimStatus" NOT NULL DEFAULT 'submitted',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "resolution" TEXT,
    "ip" INET,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "copyright_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "claim_disputes" (
    "id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "filed_by_user_id" UUID,
    "artist_id" UUID,
    "label_id" UUID,
    "statement" TEXT NOT NULL,
    "evidence_asset_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "status" "DisputeStatus" NOT NULL DEFAULT 'open',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "resolution" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "claim_disputes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fraud_flags" (
    "id" UUID NOT NULL,
    "target_type" "FraudTargetType" NOT NULL,
    "target_id" UUID,
    "target_occurred_at" TIMESTAMPTZ(3),
    "ip" INET,
    "rule" VARCHAR(64) NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,
    "details" JSONB,
    "status" "FraudFlagStatus" NOT NULL DEFAULT 'open',
    "exclude_from_royalty" BOOLEAN NOT NULL DEFAULT true,
    "period_start" TIMESTAMPTZ(3),
    "period_end" TIMESTAMPTZ(3),
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fraud_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "track_likes" (
    "user_id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "track_likes_pkey" PRIMARY KEY ("user_id","track_id")
);

-- CreateTable
CREATE TABLE "album_likes" (
    "user_id" UUID NOT NULL,
    "album_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "album_likes_pkey" PRIMARY KEY ("user_id","album_id")
);

-- CreateTable
CREATE TABLE "playlist_likes" (
    "user_id" UUID NOT NULL,
    "playlist_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "playlist_likes_pkey" PRIMARY KEY ("user_id","playlist_id")
);

-- CreateTable
CREATE TABLE "video_likes" (
    "user_id" UUID NOT NULL,
    "video_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "video_likes_pkey" PRIMARY KEY ("user_id","video_id")
);

-- CreateTable
CREATE TABLE "playlists" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID,
    "kind" "PlaylistKind" NOT NULL DEFAULT 'user',
    "title" VARCHAR(200) NOT NULL,
    "title_i18n" JSONB,
    "description" VARCHAR(1000),
    "description_i18n" JSONB,
    "cover_asset_id" UUID,
    "cover_color" VARCHAR(120),
    "visibility" "PlaylistVisibility" NOT NULL DEFAULT 'private',
    "share_token" VARCHAR(32) NOT NULL,
    "mood_id" UUID,
    "genre_id" UUID,
    "editorial_status" "PublishStatus",
    "publish_at" TIMESTAMPTZ(3),
    "unpublish_at" TIMESTAMPTZ(3),
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "track_count" INTEGER NOT NULL DEFAULT 0,
    "duration_sec" INTEGER NOT NULL DEFAULT 0,
    "like_count" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "playlists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "playlist_tracks" (
    "id" UUID NOT NULL,
    "playlist_id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "rank" VARCHAR(64) NOT NULL,
    "added_by_user_id" UUID,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "playlist_tracks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artist_follows" (
    "user_id" UUID NOT NULL,
    "artist_id" UUID NOT NULL,
    "notify" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artist_follows_pkey" PRIMARY KEY ("user_id","artist_id")
);

-- CreateTable
CREATE TABLE "user_follows" (
    "follower_id" UUID NOT NULL,
    "followee_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_follows_pkey" PRIMARY KEY ("follower_id","followee_id")
);

-- CreateTable
CREATE TABLE "downloads" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "quality" "AudioQuality" NOT NULL DEFAULT 'normal',
    "status" "DownloadStatus" NOT NULL DEFAULT 'pending',
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "license_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "last_validated_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "downloads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "search_history" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "query" VARCHAR(200) NOT NULL,
    "clicked_type" VARCHAR(32),
    "clicked_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "playback_states" (
    "user_id" UUID NOT NULL,
    "device_id" UUID,
    "track_id" UUID,
    "position_ms" INTEGER NOT NULL DEFAULT 0,
    "queue" JSONB,
    "context" JSONB,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "playback_states_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "wrapped_reports" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wrapped_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "track_id" UUID,
    "video_id" UUID,
    "parent_id" UUID,
    "root_id" UUID,
    "as_artist_id" UUID,
    "body" VARCHAR(2000) NOT NULL,
    "timestamp_ms" INTEGER,
    "status" "CommentStatus" NOT NULL DEFAULT 'published',
    "toxicity_score" DECIMAL(4,3),
    "is_pinned" BOOLEAN NOT NULL DEFAULT false,
    "like_count" INTEGER NOT NULL DEFAULT 0,
    "reply_count" INTEGER NOT NULL DEFAULT 0,
    "edited_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comment_likes" (
    "user_id" UUID NOT NULL,
    "comment_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comment_likes_pkey" PRIMARY KEY ("user_id","comment_id")
);

-- CreateTable
CREATE TABLE "shares" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "target_type" "ShareTargetType" NOT NULL,
    "target_id" UUID NOT NULL,
    "channel" "ShareChannel" NOT NULL,
    "short_code" VARCHAR(16),
    "click_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shares_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title_key" VARCHAR(120) NOT NULL,
    "params" JSONB,
    "data" JSONB,
    "image_url" VARCHAR(500),
    "campaign_id" UUID,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'pending',
    "push_token_id" UUID,
    "provider_message_id" VARCHAR(255),
    "error" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID,
    "provider" "PushProvider" NOT NULL,
    "token" VARCHAR(512) NOT NULL,
    "locale" VARCHAR(8),
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "user_id" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id","type","channel")
);

-- CreateTable
CREATE TABLE "push_campaigns" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "channels" "NotificationChannel"[],
    "content_i18n" JSONB NOT NULL,
    "data" JSONB,
    "image_url" VARCHAR(500),
    "segment" JSONB NOT NULL,
    "status" "CampaignStatus" NOT NULL DEFAULT 'draft',
    "scheduled_at" TIMESTAMPTZ(3),
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "stats" JSONB,
    "created_by_id" UUID,
    "approved_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "push_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "play_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "client_event_id" UUID NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "album_id" UUID,
    "artist_id" UUID,
    "rights_holder_type" "RightsHolderType" NOT NULL,
    "rights_holder_id" UUID NOT NULL,
    "session_id" UUID,
    "device_id" UUID,
    "platform" "DevicePlatform",
    "app_version" VARCHAR(40),
    "source" "PlaySource" NOT NULL DEFAULT 'other',
    "context_type" VARCHAR(32),
    "context_id" UUID,
    "duration_listened_ms" INTEGER NOT NULL,
    "track_duration_ms" INTEGER NOT NULL,
    "counted" BOOLEAN NOT NULL DEFAULT false,
    "not_counted_reason" VARCHAR(32),
    "skipped" BOOLEAN NOT NULL DEFAULT false,
    "quality" "AudioQuality",
    "is_offline" BOOLEAN NOT NULL DEFAULT false,
    "is_premium" BOOLEAN NOT NULL DEFAULT false,
    "ip" INET,
    "country_code" CHAR(2),
    "region_code" VARCHAR(10),
    "city" VARCHAR(100),
    "fraud_flagged" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "play_events_pkey" PRIMARY KEY ("id","occurred_at")
);

-- CreateTable
CREATE TABLE "daily_track_stats" (
    "date" DATE NOT NULL,
    "track_id" UUID NOT NULL,
    "plays" INTEGER NOT NULL DEFAULT 0,
    "streams_total" INTEGER NOT NULL DEFAULT 0,
    "unique_listeners" INTEGER NOT NULL DEFAULT 0,
    "listen_ms" BIGINT NOT NULL DEFAULT 0,
    "skips" INTEGER NOT NULL DEFAULT 0,
    "likes" INTEGER NOT NULL DEFAULT 0,
    "playlist_adds" INTEGER NOT NULL DEFAULT 0,
    "shares" INTEGER NOT NULL DEFAULT 0,
    "premium_plays" INTEGER NOT NULL DEFAULT 0,
    "by_source" JSONB,
    "by_country" JSONB,
    "by_city" JSONB,
    "by_platform" JSONB,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "daily_track_stats_pkey" PRIMARY KEY ("date","track_id")
);

-- CreateTable
CREATE TABLE "daily_artist_stats" (
    "date" DATE NOT NULL,
    "artist_id" UUID NOT NULL,
    "plays" INTEGER NOT NULL DEFAULT 0,
    "unique_listeners" INTEGER NOT NULL DEFAULT 0,
    "listen_ms" BIGINT NOT NULL DEFAULT 0,
    "new_followers" INTEGER NOT NULL DEFAULT 0,
    "lost_followers" INTEGER NOT NULL DEFAULT 0,
    "likes" INTEGER NOT NULL DEFAULT 0,
    "playlist_adds" INTEGER NOT NULL DEFAULT 0,
    "by_source" JSONB,
    "by_country" JSONB,
    "by_city" JSONB,
    "by_platform" JSONB,
    "by_age_band" JSONB,
    "by_gender" JSONB,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "daily_artist_stats_pkey" PRIMARY KEY ("date","artist_id")
);

-- CreateTable
CREATE TABLE "daily_platform_stats" (
    "date" DATE NOT NULL,
    "active_users" INTEGER NOT NULL DEFAULT 0,
    "new_users" INTEGER NOT NULL DEFAULT 0,
    "plays" BIGINT NOT NULL DEFAULT 0,
    "listen_ms" BIGINT NOT NULL DEFAULT 0,
    "premium_users" INTEGER NOT NULL DEFAULT 0,
    "new_subscriptions" INTEGER NOT NULL DEFAULT 0,
    "revenue_minor" BIGINT NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "by_platform" JSONB,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "daily_platform_stats_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "charts" (
    "id" UUID NOT NULL,
    "period" "ChartPeriod" NOT NULL,
    "genre_id" UUID,
    "country_code" CHAR(2),
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "charts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chart_entries" (
    "chart_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "track_id" UUID NOT NULL,
    "plays" INTEGER NOT NULL,
    "previous_position" INTEGER,
    "peak_position" INTEGER,
    "weeks_on_chart" INTEGER,

    CONSTRAINT "chart_entries_pkey" PRIMARY KEY ("chart_id","position")
);

-- CreateTable
CREATE TABLE "contract_templates" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "audience" "ContractAudience" NOT NULL,
    "title_i18n" JSONB NOT NULL,
    "requires_signature" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contract_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_versions" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "ContractVersionStatus" NOT NULL DEFAULT 'draft',
    "changelog" TEXT,
    "requires_resign" BOOLEAN NOT NULL DEFAULT true,
    "effective_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contract_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_version_texts" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "locale" VARCHAR(8) NOT NULL,
    "body" TEXT NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_version_texts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_signatures" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "signer_user_id" UUID NOT NULL,
    "artist_id" UUID,
    "label_id" UUID,
    "method" "SignatureMethod" NOT NULL,
    "locale" VARCHAR(8) NOT NULL,
    "text_sha256" VARCHAR(64) NOT NULL,
    "ip" INET NOT NULL,
    "user_agent" VARCHAR(512) NOT NULL,
    "device_id" UUID,
    "otp_code_id" UUID,
    "signer_phone" VARCHAR(20),
    "eimzo_signature" TEXT,
    "eimzo_certificate" JSONB,
    "pdf_asset_id" UUID,
    "pdf_storage_key" VARCHAR(512),
    "pdf_sha256" VARCHAR(64),
    "signed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "superseded_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoke_reason" TEXT,

    CONSTRAINT "contract_signatures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plans" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name_i18n" JSONB NOT NULL,
    "description_i18n" JSONB,
    "features" JSONB NOT NULL,
    "max_members" INTEGER NOT NULL DEFAULT 1,
    "requires_student_verification" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_public" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_prices" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "period" "BillingPeriod" NOT NULL,
    "interval_count" INTEGER NOT NULL DEFAULT 1,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "amount_minor" BIGINT NOT NULL,
    "trial_days" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "valid_from" TIMESTAMPTZ(3),
    "valid_to" TIMESTAMPTZ(3),
    "app_store_product_id" VARCHAR(255),
    "google_play_product_id" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "plan_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "plan_price_id" UUID,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'pending',
    "provider" "BillingProvider" NOT NULL,
    "external_subscription_id" VARCHAR(255),
    "payment_method_id" UUID,
    "current_period_start" TIMESTAMPTZ(3),
    "current_period_end" TIMESTAMPTZ(3),
    "trial_ends_at" TIMESTAMPTZ(3),
    "grace_until" TIMESTAMPTZ(3),
    "auto_renew" BOOLEAN NOT NULL DEFAULT true,
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "canceled_at" TIMESTAMPTZ(3),
    "cancel_reason" VARCHAR(255),
    "ended_at" TIMESTAMPTZ(3),
    "promo_redemption_id" UUID,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_members" (
    "id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "user_id" UUID,
    "role" "SubscriptionMemberRole" NOT NULL DEFAULT 'member',
    "status" "SubscriptionMemberStatus" NOT NULL DEFAULT 'invited',
    "invite_phone" VARCHAR(20),
    "invite_token_hash" VARCHAR(128),
    "invite_expires_at" TIMESTAMPTZ(3),
    "invited_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "joined_at" TIMESTAMPTZ(3),
    "removed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscription_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_events" (
    "id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "from_status" "SubscriptionStatus",
    "to_status" "SubscriptionStatus" NOT NULL,
    "reason" VARCHAR(255),
    "payment_id" UUID,
    "actor_user_id" UUID,
    "data" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_methods" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "BillingProvider" NOT NULL,
    "type" "PaymentMethodType" NOT NULL DEFAULT 'card',
    "provider_token_enc" TEXT NOT NULL,
    "brand" "CardBrand",
    "last4" VARCHAR(4),
    "exp_month" INTEGER,
    "exp_year" INTEGER,
    "holder_name" VARCHAR(120),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "status" "PaymentMethodStatus" NOT NULL DEFAULT 'active',
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_methods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "subscription_id" UUID,
    "advertiser_id" UUID,
    "purpose" "PaymentPurpose" NOT NULL,
    "provider" "BillingProvider" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'pending',
    "billing_period_start" TIMESTAMPTZ(3),
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "fee_minor" BIGINT NOT NULL DEFAULT 0,
    "tax_minor" BIGINT NOT NULL DEFAULT 0,
    "refunded_minor" BIGINT NOT NULL DEFAULT 0,
    "provider_transaction_id" VARCHAR(255),
    "order_ref" VARCHAR(64) NOT NULL,
    "payment_method_id" UUID,
    "promo_redemption_id" UUID,
    "failure_code" VARCHAR(64),
    "failure_message" TEXT,
    "raw_payload" JSONB,
    "paid_at" TIMESTAMPTZ(3),
    "canceled_at" TIMESTAMPTZ(3),
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_provider_transactions" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "provider" "BillingProvider" NOT NULL,
    "provider_transaction_id" VARCHAR(255) NOT NULL,
    "state" INTEGER NOT NULL,
    "reason" INTEGER,
    "provider_time" BIGINT,
    "create_time" TIMESTAMPTZ(3),
    "perform_time" TIMESTAMPTZ(3),
    "cancel_time" TIMESTAMPTZ(3),
    "merchant_prepare_id" BIGINT,
    "amount_minor" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_provider_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revenue_recognitions" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "period_month" DATE NOT NULL,
    "source" "RevenueSource" NOT NULL,
    "gross_minor" BIGINT NOT NULL,
    "fees_minor" BIGINT NOT NULL DEFAULT 0,
    "taxes_minor" BIGINT NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "original_currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "original_amount_minor" BIGINT NOT NULL,
    "fx_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
    "royalty_input_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "revenue_recognitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" UUID NOT NULL,
    "payment_id" UUID,
    "provider" "BillingProvider" NOT NULL,
    "event_type" VARCHAR(64) NOT NULL,
    "external_event_id" VARCHAR(255),
    "signature_valid" BOOLEAN NOT NULL,
    "payload" JSONB NOT NULL,
    "ip" INET,
    "processed_at" TIMESTAMPTZ(3),
    "error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "id" UUID NOT NULL,
    "scope" VARCHAR(100) NOT NULL,
    "key" VARCHAR(255) NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "response_code" INTEGER,
    "response_body" JSONB,
    "locked_until" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "provider" "BillingProvider" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "status" "RefundStatus" NOT NULL DEFAULT 'pending',
    "reason" TEXT,
    "provider_refund_id" VARCHAR(255),
    "requested_by_id" UUID,
    "processed_at" TIMESTAMPTZ(3),
    "raw_payload" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_receipts" (
    "id" UUID NOT NULL,
    "payment_id" UUID,
    "refund_id" UUID,
    "type" "FiscalReceiptType" NOT NULL,
    "status" "FiscalReceiptStatus" NOT NULL DEFAULT 'pending',
    "provider" VARCHAR(32) NOT NULL,
    "receipt_id" VARCHAR(128),
    "fiscal_sign" VARCHAR(128),
    "terminal_id" VARCHAR(64),
    "qr_code_url" VARCHAR(500),
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "raw_payload" JSONB,
    "issued_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fiscal_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_codes" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "description" VARCHAR(255),
    "type" "PromoCodeType" NOT NULL,
    "percent_off_bps" INTEGER,
    "amount_off_minor" BIGINT,
    "currency" CHAR(3),
    "trial_days" INTEGER,
    "free_period_days" INTEGER,
    "plan_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "max_redemptions" INTEGER,
    "per_user_limit" INTEGER NOT NULL DEFAULT 1,
    "redeemed_count" INTEGER NOT NULL DEFAULT 0,
    "first_time_only" BOOLEAN NOT NULL DEFAULT false,
    "valid_from" TIMESTAMPTZ(3),
    "valid_to" TIMESTAMPTZ(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_redemptions" (
    "id" UUID NOT NULL,
    "promo_code_id" UUID NOT NULL,
    "user_id" UUID,
    "redemption_number" INTEGER NOT NULL DEFAULT 1,
    "subscription_id" UUID,
    "payment_id" UUID,
    "discount_minor" BIGINT NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_verifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'pending',
    "institution" VARCHAR(255) NOT NULL,
    "document_asset_id" UUID,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "student_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advertisers" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "legal_name" VARCHAR(255),
    "tax_id" VARCHAR(20),
    "contact_email" VARCHAR(254),
    "contact_phone" VARCHAR(20),
    "status" "PartnerStatus" NOT NULL DEFAULT 'pending',
    "balance_minor" BIGINT NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "advertisers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advertiser_members" (
    "id" UUID NOT NULL,
    "advertiser_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "AdvertiserMemberRole" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "advertiser_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_campaigns" (
    "id" UUID NOT NULL,
    "advertiser_id" UUID,
    "name" VARCHAR(200) NOT NULL,
    "status" "AdCampaignStatus" NOT NULL DEFAULT 'draft',
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "pricing_model" "AdPricingModel" NOT NULL DEFAULT 'flat',
    "bid_minor" BIGINT,
    "budget_minor" BIGINT,
    "daily_budget_minor" BIGINT,
    "spent_minor" BIGINT NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "total_impression_cap" INTEGER,
    "daily_impression_cap" INTEGER,
    "frequency_cap" JSONB,
    "targeting" JSONB,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "approved_by_id" UUID,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ad_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_creatives" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "format" "AdFormat" NOT NULL,
    "placements" "AdPlacement"[],
    "status" "AdCreativeStatus" NOT NULL DEFAULT 'draft',
    "name" VARCHAR(200) NOT NULL,
    "title" VARCHAR(120),
    "body" VARCHAR(500),
    "click_url" VARCHAR(1000),
    "asset_id" UUID,
    "duration_ms" INTEGER,
    "skippable_after_ms" INTEGER,
    "locale" VARCHAR(8),
    "weight" INTEGER NOT NULL DEFAULT 1,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ad_creatives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_impressions" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "creative_id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "user_id" UUID,
    "device_id" UUID,
    "placement" "AdPlacement" NOT NULL,
    "platform" "DevicePlatform",
    "country_code" CHAR(2),
    "city" VARCHAR(100),
    "viewed_ms" INTEGER,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "skipped" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_impressions_pkey" PRIMARY KEY ("id","occurred_at")
);

-- CreateTable
CREATE TABLE "ad_clicks" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "impression_id" UUID,
    "creative_id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_clicks_pkey" PRIMARY KEY ("id","occurred_at")
);

-- CreateTable
CREATE TABLE "daily_ad_stats" (
    "date" DATE NOT NULL,
    "creative_id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "completions" INTEGER NOT NULL DEFAULT 0,
    "unique_users" INTEGER NOT NULL DEFAULT 0,
    "spend_minor" BIGINT NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "daily_ad_stats_pkey" PRIMARY KEY ("date","creative_id")
);

-- CreateTable
CREATE TABLE "royalty_periods" (
    "id" UUID NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "status" "RoyaltyPeriodStatus" NOT NULL DEFAULT 'open',
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "approved_run_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "notes" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "royalty_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "royalty_revenue_inputs" (
    "id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "source" "RevenueSource" NOT NULL,
    "description" VARCHAR(255),
    "gross_minor" BIGINT NOT NULL,
    "fees_minor" BIGINT NOT NULL DEFAULT 0,
    "taxes_minor" BIGINT NOT NULL DEFAULT 0,
    "original_currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "original_amount_minor" BIGINT,
    "fx_rate" DECIMAL(18,8) NOT NULL DEFAULT 1,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "royalty_revenue_inputs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "royalty_calculation_runs" (
    "id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "run_number" INTEGER NOT NULL,
    "status" "RoyaltyRunStatus" NOT NULL DEFAULT 'running',
    "config_snapshot" JSONB NOT NULL,
    "inputs_hash" VARCHAR(64) NOT NULL,
    "net_revenue_minor" BIGINT NOT NULL DEFAULT 0,
    "platform_share_minor" BIGINT NOT NULL DEFAULT 0,
    "pool_minor" BIGINT NOT NULL DEFAULT 0,
    "total_counted_plays" BIGINT NOT NULL DEFAULT 0,
    "total_held_plays" BIGINT NOT NULL DEFAULT 0,
    "rounding_remainder_minor" BIGINT NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "royalty_calculation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "royalty_track_totals" (
    "run_id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "counted_plays" BIGINT NOT NULL DEFAULT 0,
    "held_plays" BIGINT NOT NULL DEFAULT 0,
    "excluded_plays" BIGINT NOT NULL DEFAULT 0,
    "premium_plays" BIGINT NOT NULL DEFAULT 0,
    "amount_minor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "royalty_track_totals_pkey" PRIMARY KEY ("run_id","track_id")
);

-- CreateTable
CREATE TABLE "royalty_holds" (
    "id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "valid_to" TIMESTAMPTZ(3),
    "reason" VARCHAR(255) NOT NULL,
    "claim_id" UUID,
    "created_by_id" UUID,
    "resolution" VARCHAR(16),
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "royalty_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "royalty_statements" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "holder_type" "RightsHolderType" NOT NULL,
    "artist_id" UUID,
    "label_id" UUID,
    "counted_plays" BIGINT NOT NULL DEFAULT 0,
    "held_plays" BIGINT NOT NULL DEFAULT 0,
    "share_ppm" INTEGER NOT NULL DEFAULT 0,
    "amount_minor" BIGINT NOT NULL DEFAULT 0,
    "held_amount_minor" BIGINT NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "status" "RoyaltyStatementStatus" NOT NULL DEFAULT 'draft',
    "pdf_asset_id" UUID,
    "finalized_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "royalty_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "royalty_statement_lines" (
    "id" UUID NOT NULL,
    "statement_id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "split_id" UUID,
    "counted_plays" BIGINT NOT NULL,
    "held_plays" BIGINT NOT NULL DEFAULT 0,
    "share_bps" INTEGER NOT NULL DEFAULT 10000,
    "amount_minor" BIGINT NOT NULL,
    "held_amount_minor" BIGINT NOT NULL DEFAULT 0,
    "premium_plays" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "royalty_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" UUID NOT NULL,
    "holder_type" "RightsHolderType" NOT NULL,
    "artist_id" UUID,
    "label_id" UUID,
    "type" "LedgerEntryType" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "statement_id" UUID,
    "payout_request_id" UUID,
    "payout_id" UUID,
    "royalty_hold_id" UUID,
    "note" VARCHAR(500),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payout_accounts" (
    "id" UUID NOT NULL,
    "holder_type" "RightsHolderType" NOT NULL,
    "artist_id" UUID,
    "label_id" UUID,
    "type" "PayoutAccountType" NOT NULL,
    "details_enc" TEXT NOT NULL,
    "display_mask" VARCHAR(64) NOT NULL,
    "holder_name" VARCHAR(200) NOT NULL,
    "bank_name" VARCHAR(200),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "status" "PayoutAccountStatus" NOT NULL DEFAULT 'pending_verification',
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "payout_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payout_requests" (
    "id" UUID NOT NULL,
    "holder_type" "RightsHolderType" NOT NULL,
    "artist_id" UUID,
    "label_id" UUID,
    "payout_account_id" UUID NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "status" "PayoutRequestStatus" NOT NULL DEFAULT 'pending',
    "requested_by_user_id" UUID NOT NULL,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payout_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payouts" (
    "id" UUID NOT NULL,
    "payout_request_id" UUID,
    "holder_type" "RightsHolderType" NOT NULL,
    "artist_id" UUID,
    "label_id" UUID,
    "payout_account_id" UUID NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "fee_minor" BIGINT NOT NULL DEFAULT 0,
    "tax_withheld_minor" BIGINT NOT NULL DEFAULT 0,
    "net_amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "status" "PayoutStatus" NOT NULL DEFAULT 'processing',
    "external_ref" VARCHAR(255),
    "failure_reason" TEXT,
    "paid_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "home_layout_sections" (
    "id" UUID NOT NULL,
    "type" "HomeSectionType" NOT NULL,
    "title_i18n" JSONB,
    "locale" VARCHAR(8),
    "platforms" "DevicePlatform"[],
    "position" INTEGER NOT NULL DEFAULT 0,
    "config" JSONB,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "home_layout_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "featured_items" (
    "id" UUID NOT NULL,
    "target_type" "FeaturedTargetType" NOT NULL,
    "target_id" UUID NOT NULL,
    "slot" VARCHAR(32) NOT NULL,
    "title_i18n" JSONB,
    "subtitle_i18n" JSONB,
    "image_asset_id" UUID,
    "locale" VARCHAR(8),
    "position" INTEGER NOT NULL DEFAULT 0,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "featured_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cms_pages" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "status" "PublishStatus" NOT NULL DEFAULT 'draft',
    "published_at" TIMESTAMPTZ(3),
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cms_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cms_page_contents" (
    "id" UUID NOT NULL,
    "page_id" UUID NOT NULL,
    "locale" VARCHAR(8) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "body" TEXT NOT NULL,
    "seo_title" VARCHAR(255),
    "seo_description" VARCHAR(500),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cms_page_contents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "translation_overrides" (
    "id" UUID NOT NULL,
    "namespace" VARCHAR(32) NOT NULL DEFAULT 'all',
    "key" VARCHAR(255) NOT NULL,
    "locale" VARCHAR(8) NOT NULL,
    "value" TEXT NOT NULL,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "translation_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_versions" (
    "id" UUID NOT NULL,
    "platform" "AppPlatform" NOT NULL,
    "latest_version" VARCHAR(32) NOT NULL,
    "min_supported_version" VARCHAR(32) NOT NULL,
    "force_update" BOOLEAN NOT NULL DEFAULT false,
    "store_url" VARCHAR(500),
    "release_notes_i18n" JSONB,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "app_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_tickets" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "user_id" UUID,
    "contact_email" VARCHAR(254),
    "contact_phone" VARCHAR(20),
    "subject" VARCHAR(255) NOT NULL,
    "category" "TicketCategory" NOT NULL DEFAULT 'other',
    "priority" "TicketPriority" NOT NULL DEFAULT 'normal',
    "status" "TicketStatus" NOT NULL DEFAULT 'open',
    "assigned_to_id" UUID,
    "related_type" VARCHAR(32),
    "related_id" UUID,
    "locale" VARCHAR(8),
    "first_response_at" TIMESTAMPTZ(3),
    "resolved_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_messages" (
    "id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "author_user_id" UUID,
    "is_staff" BOOLEAN NOT NULL DEFAULT false,
    "is_internal" BOOLEAN NOT NULL DEFAULT false,
    "body" TEXT NOT NULL,
    "attachment_asset_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bulk_import_jobs" (
    "id" UUID NOT NULL,
    "type" "ImportJobType" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'pending',
    "file_asset_id" UUID,
    "options" JSONB,
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "processed_rows" INTEGER NOT NULL DEFAULT 0,
    "success_rows" INTEGER NOT NULL DEFAULT 0,
    "failed_rows" INTEGER NOT NULL DEFAULT 0,
    "dry_run" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "created_by_id" UUID,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bulk_import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bulk_import_rows" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "status" "ImportRowStatus" NOT NULL DEFAULT 'pending',
    "input" JSONB NOT NULL,
    "entity_type" VARCHAR(32),
    "entity_id" UUID,
    "errors" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bulk_import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entity_changes" (
    "id" UUID NOT NULL,
    "entity_type" VARCHAR(64) NOT NULL,
    "entity_id" UUID NOT NULL,
    "diff" JSONB NOT NULL,
    "actor_user_id" UUID,
    "source" VARCHAR(32) NOT NULL DEFAULT 'system',
    "reverted_by_id" UUID,
    "revert_of_id" UUID,
    "request_id" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entity_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entity_merges" (
    "id" UUID NOT NULL,
    "entity_type" "MergeEntityType" NOT NULL,
    "target_id" UUID NOT NULL,
    "source_ids" UUID[],
    "summary" JSONB,
    "snapshot" JSONB,
    "actor_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entity_merges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" VARCHAR(100) NOT NULL,
    "value" JSONB NOT NULL,
    "description" VARCHAR(500),
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "feature_flags" (
    "id" UUID NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "rollout_percent" INTEGER NOT NULL DEFAULT 0,
    "targeting" JSONB,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID,
    "impersonator_user_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "entity_type" VARCHAR(64),
    "entity_id" VARCHAR(128),
    "before" JSONB,
    "after" JSONB,
    "meta" JSONB,
    "ip" INET,
    "user_agent" VARCHAR(512),
    "request_id" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "users_phone_idx" ON "users"("phone");

-- CreateIndex
CREATE INDEX "users_email_idx" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_username_idx" ON "users"("username");

-- CreateIndex
CREATE INDEX "users_avatar_asset_id_idx" ON "users"("avatar_asset_id");

-- CreateIndex
CREATE INDEX "users_status_created_at_idx" ON "users"("status", "created_at");

-- CreateIndex
CREATE INDEX "users_display_name_idx" ON "users" USING GIN ("display_name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "auth_identities_user_id_idx" ON "auth_identities"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_identities_provider_provider_user_id_key" ON "auth_identities"("provider", "provider_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_refresh_token_hash_key" ON "sessions"("refresh_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_impersonation_id_key" ON "sessions"("impersonation_id");

-- CreateIndex
CREATE INDEX "sessions_user_id_revoked_at_idx" ON "sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "sessions_device_id_idx" ON "sessions"("device_id");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE INDEX "devices_install_id_idx" ON "devices"("install_id");

-- CreateIndex
CREATE UNIQUE INDEX "devices_user_id_install_id_key" ON "devices"("user_id", "install_id");

-- CreateIndex
CREATE INDEX "user_roles_role_idx" ON "user_roles"("role");

-- CreateIndex
CREATE UNIQUE INDEX "user_roles_user_id_role_key" ON "user_roles"("user_id", "role");

-- CreateIndex
CREATE INDEX "mfa_factors_user_id_idx" ON "mfa_factors"("user_id");

-- CreateIndex
CREATE INDEX "mfa_recovery_codes_user_id_idx" ON "mfa_recovery_codes"("user_id");

-- CreateIndex
CREATE INDEX "otp_codes_target_purpose_created_at_idx" ON "otp_codes"("target", "purpose", "created_at");

-- CreateIndex
CREATE INDEX "otp_codes_expires_at_idx" ON "otp_codes"("expires_at");

-- CreateIndex
CREATE INDEX "sms_logs_phone_created_at_idx" ON "sms_logs"("phone", "created_at");

-- CreateIndex
CREATE INDEX "sms_logs_created_at_idx" ON "sms_logs"("created_at");

-- CreateIndex
CREATE INDEX "sms_logs_otp_code_id_idx" ON "sms_logs"("otp_code_id");

-- CreateIndex
CREATE INDEX "sms_logs_provider_status_created_at_idx" ON "sms_logs"("provider", "status", "created_at");

-- CreateIndex
CREATE INDEX "user_bans_user_id_lifted_at_idx" ON "user_bans"("user_id", "lifted_at");

-- CreateIndex
CREATE INDEX "data_requests_status_created_at_idx" ON "data_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "data_requests_user_id_idx" ON "data_requests"("user_id");

-- CreateIndex
CREATE INDEX "data_requests_result_asset_id_idx" ON "data_requests"("result_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "admin_roles_code_key" ON "admin_roles"("code");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "admin_role_assignments_admin_role_id_idx" ON "admin_role_assignments"("admin_role_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_role_assignments_user_id_admin_role_id_key" ON "admin_role_assignments"("user_id", "admin_role_id");

-- CreateIndex
CREATE INDEX "admin_login_history_user_id_created_at_idx" ON "admin_login_history"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "admin_login_history_ip_created_at_idx" ON "admin_login_history"("ip", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ip_allowlist_scope_cidr_key" ON "ip_allowlist"("scope", "cidr");

-- CreateIndex
CREATE INDEX "impersonation_sessions_admin_user_id_started_at_idx" ON "impersonation_sessions"("admin_user_id", "started_at");

-- CreateIndex
CREATE INDEX "impersonation_sessions_target_user_id_started_at_idx" ON "impersonation_sessions"("target_user_id", "started_at");

-- CreateIndex
CREATE INDEX "approval_requests_status_created_at_idx" ON "approval_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "approval_requests_requested_by_id_idx" ON "approval_requests"("requested_by_id");

-- CreateIndex
CREATE INDEX "artists_slug_idx" ON "artists"("slug");

-- CreateIndex
CREATE INDEX "artists_avatar_asset_id_idx" ON "artists"("avatar_asset_id");

-- CreateIndex
CREATE INDEX "artists_banner_asset_id_idx" ON "artists"("banner_asset_id");

-- CreateIndex
CREATE INDEX "artists_status_verified_at_idx" ON "artists"("status", "verified_at");

-- CreateIndex
CREATE INDEX "artists_name_idx" ON "artists" USING GIN ("name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "artist_members_user_id_idx" ON "artist_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "artist_members_artist_id_user_id_key" ON "artist_members"("artist_id", "user_id");

-- CreateIndex
CREATE INDEX "artist_events_artist_id_starts_at_idx" ON "artist_events"("artist_id", "starts_at");

-- CreateIndex
CREATE INDEX "labels_slug_idx" ON "labels"("slug");

-- CreateIndex
CREATE INDEX "labels_logo_asset_id_idx" ON "labels"("logo_asset_id");

-- CreateIndex
CREATE INDEX "labels_banner_asset_id_idx" ON "labels"("banner_asset_id");

-- CreateIndex
CREATE INDEX "labels_status_idx" ON "labels"("status");

-- CreateIndex
CREATE INDEX "label_members_user_id_idx" ON "label_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "label_members_label_id_user_id_key" ON "label_members"("label_id", "user_id");

-- CreateIndex
CREATE INDEX "label_artists_label_id_status_idx" ON "label_artists"("label_id", "status");

-- CreateIndex
CREATE INDEX "label_artists_artist_id_status_idx" ON "label_artists"("artist_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "label_invitations_token_hash_key" ON "label_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "label_invitations_label_id_status_idx" ON "label_invitations"("label_id", "status");

-- CreateIndex
CREATE INDEX "label_invitations_artist_id_idx" ON "label_invitations"("artist_id");

-- CreateIndex
CREATE INDEX "label_invitations_phone_idx" ON "label_invitations"("phone");

-- CreateIndex
CREATE INDEX "partner_applications_status_submitted_at_idx" ON "partner_applications"("status", "submitted_at");

-- CreateIndex
CREATE INDEX "partner_applications_user_id_idx" ON "partner_applications"("user_id");

-- CreateIndex
CREATE INDEX "artist_profile_claims_status_created_at_idx" ON "artist_profile_claims"("status", "created_at");

-- CreateIndex
CREATE INDEX "artist_profile_claims_artist_id_idx" ON "artist_profile_claims"("artist_id");

-- CreateIndex
CREATE INDEX "artist_profile_claims_user_id_idx" ON "artist_profile_claims"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "genres_slug_key" ON "genres"("slug");

-- CreateIndex
CREATE INDEX "genres_parent_id_idx" ON "genres"("parent_id");

-- CreateIndex
CREATE INDEX "genres_icon_asset_id_idx" ON "genres"("icon_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "moods_slug_key" ON "moods"("slug");

-- CreateIndex
CREATE INDEX "moods_icon_asset_id_idx" ON "moods"("icon_asset_id");

-- CreateIndex
CREATE INDEX "albums_slug_idx" ON "albums"("slug");

-- CreateIndex
CREATE INDEX "albums_upc_idx" ON "albums"("upc");

-- CreateIndex
CREATE INDEX "albums_cover_asset_id_idx" ON "albums"("cover_asset_id");

-- CreateIndex
CREATE INDEX "albums_genre_id_idx" ON "albums"("genre_id");

-- CreateIndex
CREATE INDEX "albums_status_release_date_idx" ON "albums"("status", "release_date");

-- CreateIndex
CREATE INDEX "albums_status_published_at_idx" ON "albums"("status", "published_at");

-- CreateIndex
CREATE INDEX "albums_owner_artist_id_idx" ON "albums"("owner_artist_id");

-- CreateIndex
CREATE INDEX "albums_owner_label_id_idx" ON "albums"("owner_label_id");

-- CreateIndex
CREATE INDEX "albums_title_idx" ON "albums" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "album_artists_artist_id_album_id_idx" ON "album_artists"("artist_id", "album_id");

-- CreateIndex
CREATE INDEX "tracks_slug_idx" ON "tracks"("slug");

-- CreateIndex
CREATE INDEX "tracks_isrc_idx" ON "tracks"("isrc");

-- CreateIndex
CREATE INDEX "tracks_original_track_id_idx" ON "tracks"("original_track_id");

-- CreateIndex
CREATE INDEX "tracks_cover_asset_id_idx" ON "tracks"("cover_asset_id");

-- CreateIndex
CREATE INDEX "tracks_audio_asset_id_idx" ON "tracks"("audio_asset_id");

-- CreateIndex
CREATE INDEX "tracks_status_published_at_idx" ON "tracks"("status", "published_at");

-- CreateIndex
CREATE INDEX "tracks_status_release_at_idx" ON "tracks"("status", "release_at");

-- CreateIndex
CREATE INDEX "tracks_owner_artist_id_idx" ON "tracks"("owner_artist_id");

-- CreateIndex
CREATE INDEX "tracks_owner_label_id_idx" ON "tracks"("owner_label_id");

-- CreateIndex
CREATE INDEX "tracks_genre_id_status_idx" ON "tracks"("genre_id", "status");

-- CreateIndex
CREATE INDEX "tracks_title_idx" ON "tracks" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "track_artists_artist_id_track_id_idx" ON "track_artists"("artist_id", "track_id");

-- CreateIndex
CREATE INDEX "track_credits_track_id_idx" ON "track_credits"("track_id");

-- CreateIndex
CREATE INDEX "track_credits_artist_id_idx" ON "track_credits"("artist_id");

-- CreateIndex
CREATE INDEX "track_rights_splits_track_id_valid_from_idx" ON "track_rights_splits"("track_id", "valid_from");

-- CreateIndex
CREATE INDEX "track_rights_splits_artist_id_idx" ON "track_rights_splits"("artist_id");

-- CreateIndex
CREATE INDEX "track_rights_splits_label_id_idx" ON "track_rights_splits"("label_id");

-- CreateIndex
CREATE INDEX "release_tracks_track_id_idx" ON "release_tracks"("track_id");

-- CreateIndex
CREATE UNIQUE INDEX "release_tracks_album_id_disc_number_position_key" ON "release_tracks"("album_id", "disc_number", "position");

-- CreateIndex
CREATE INDEX "track_revisions_status_created_at_idx" ON "track_revisions"("status", "created_at");

-- CreateIndex
CREATE INDEX "track_revisions_audio_asset_id_idx" ON "track_revisions"("audio_asset_id");

-- CreateIndex
CREATE INDEX "track_revisions_cover_asset_id_idx" ON "track_revisions"("cover_asset_id");

-- CreateIndex
CREATE INDEX "track_revisions_moderation_item_id_idx" ON "track_revisions"("moderation_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "track_revisions_entity_id_revision_key" ON "track_revisions"("entity_id", "revision");

-- CreateIndex
CREATE INDEX "album_revisions_status_created_at_idx" ON "album_revisions"("status", "created_at");

-- CreateIndex
CREATE INDEX "album_revisions_cover_asset_id_idx" ON "album_revisions"("cover_asset_id");

-- CreateIndex
CREATE INDEX "album_revisions_moderation_item_id_idx" ON "album_revisions"("moderation_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "album_revisions_entity_id_revision_key" ON "album_revisions"("entity_id", "revision");

-- CreateIndex
CREATE INDEX "release_availability_album_id_idx" ON "release_availability"("album_id");

-- CreateIndex
CREATE INDEX "release_availability_track_id_idx" ON "release_availability"("track_id");

-- CreateIndex
CREATE INDEX "slug_redirects_entity_type_entity_id_idx" ON "slug_redirects"("entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "slug_redirects_entity_type_old_slug_key" ON "slug_redirects"("entity_type", "old_slug");

-- CreateIndex
CREATE INDEX "track_moods_mood_id_idx" ON "track_moods"("mood_id");

-- CreateIndex
CREATE INDEX "media_assets_parent_id_kind_idx" ON "media_assets"("parent_id", "kind");

-- CreateIndex
CREATE INDEX "media_assets_status_created_at_idx" ON "media_assets"("status", "created_at");

-- CreateIndex
CREATE INDEX "media_assets_fingerprint_hash_idx" ON "media_assets"("fingerprint_hash");

-- CreateIndex
CREATE INDEX "media_assets_uploaded_by_id_idx" ON "media_assets"("uploaded_by_id");

-- CreateIndex
CREATE INDEX "media_assets_encryption_key_id_idx" ON "media_assets"("encryption_key_id");

-- CreateIndex
CREATE INDEX "media_assets_owner_entity_type_owner_entity_id_idx" ON "media_assets"("owner_entity_type", "owner_entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_bucket_storage_key_key" ON "media_assets"("bucket", "storage_key");

-- CreateIndex
CREATE INDEX "audio_fingerprint_matches_matched_asset_id_idx" ON "audio_fingerprint_matches"("matched_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "audio_fingerprint_matches_asset_id_matched_asset_id_key" ON "audio_fingerprint_matches"("asset_id", "matched_asset_id");

-- CreateIndex
CREATE INDEX "lyrics_track_id_language_idx" ON "lyrics"("track_id", "language");

-- CreateIndex
CREATE INDEX "videos_slug_idx" ON "videos"("slug");

-- CreateIndex
CREATE INDEX "videos_status_published_at_idx" ON "videos"("status", "published_at");

-- CreateIndex
CREATE INDEX "videos_track_id_idx" ON "videos"("track_id");

-- CreateIndex
CREATE INDEX "videos_original_asset_id_idx" ON "videos"("original_asset_id");

-- CreateIndex
CREATE INDEX "videos_thumbnail_asset_id_idx" ON "videos"("thumbnail_asset_id");

-- CreateIndex
CREATE INDEX "videos_owner_artist_id_idx" ON "videos"("owner_artist_id");

-- CreateIndex
CREATE INDEX "videos_owner_label_id_idx" ON "videos"("owner_label_id");

-- CreateIndex
CREATE INDEX "video_artists_artist_id_idx" ON "video_artists"("artist_id");

-- CreateIndex
CREATE INDEX "ringtones_status_created_at_idx" ON "ringtones"("status", "created_at");

-- CreateIndex
CREATE INDEX "ringtones_artist_id_idx" ON "ringtones"("artist_id");

-- CreateIndex
CREATE INDEX "ringtones_track_id_idx" ON "ringtones"("track_id");

-- CreateIndex
CREATE INDEX "ringtones_audio_asset_id_idx" ON "ringtones"("audio_asset_id");

-- CreateIndex
CREATE INDEX "ringtone_downloads_user_id_created_at_idx" ON "ringtone_downloads"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ringtone_downloads_ringtone_id_idx" ON "ringtone_downloads"("ringtone_id");

-- CreateIndex
CREATE INDEX "moderation_items_status_priority_created_at_idx" ON "moderation_items"("status", "priority", "created_at");

-- CreateIndex
CREATE INDEX "moderation_items_target_type_target_id_idx" ON "moderation_items"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "moderation_items_assigned_to_id_status_idx" ON "moderation_items"("assigned_to_id", "status");

-- CreateIndex
CREATE INDEX "moderation_decisions_item_id_created_at_idx" ON "moderation_decisions"("item_id", "created_at");

-- CreateIndex
CREATE INDEX "moderation_decisions_reason_id_idx" ON "moderation_decisions"("reason_id");

-- CreateIndex
CREATE UNIQUE INDEX "moderation_reasons_code_key" ON "moderation_reasons"("code");

-- CreateIndex
CREATE INDEX "reports_status_created_at_idx" ON "reports"("status", "created_at");

-- CreateIndex
CREATE INDEX "reports_target_type_target_id_idx" ON "reports"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "reports_reporter_user_id_idx" ON "reports"("reporter_user_id");

-- CreateIndex
CREATE INDEX "reports_moderation_item_id_idx" ON "reports"("moderation_item_id");

-- CreateIndex
CREATE INDEX "copyright_claims_status_created_at_idx" ON "copyright_claims"("status", "created_at");

-- CreateIndex
CREATE INDEX "copyright_claims_target_type_target_id_idx" ON "copyright_claims"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "claim_disputes_claim_id_idx" ON "claim_disputes"("claim_id");

-- CreateIndex
CREATE INDEX "claim_disputes_status_idx" ON "claim_disputes"("status");

-- CreateIndex
CREATE INDEX "fraud_flags_target_type_target_id_idx" ON "fraud_flags"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "fraud_flags_status_created_at_idx" ON "fraud_flags"("status", "created_at");

-- CreateIndex
CREATE INDEX "track_likes_user_id_created_at_idx" ON "track_likes"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "track_likes_track_id_idx" ON "track_likes"("track_id");

-- CreateIndex
CREATE INDEX "album_likes_user_id_created_at_idx" ON "album_likes"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "album_likes_album_id_idx" ON "album_likes"("album_id");

-- CreateIndex
CREATE INDEX "playlist_likes_user_id_created_at_idx" ON "playlist_likes"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "playlist_likes_playlist_id_idx" ON "playlist_likes"("playlist_id");

-- CreateIndex
CREATE INDEX "video_likes_video_id_idx" ON "video_likes"("video_id");

-- CreateIndex
CREATE UNIQUE INDEX "playlists_share_token_key" ON "playlists"("share_token");

-- CreateIndex
CREATE INDEX "playlists_owner_user_id_updated_at_idx" ON "playlists"("owner_user_id", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "playlists_kind_editorial_status_publish_at_idx" ON "playlists"("kind", "editorial_status", "publish_at");

-- CreateIndex
CREATE INDEX "playlists_visibility_like_count_idx" ON "playlists"("visibility", "like_count");

-- CreateIndex
CREATE INDEX "playlists_cover_asset_id_idx" ON "playlists"("cover_asset_id");

-- CreateIndex
CREATE INDEX "playlists_mood_id_idx" ON "playlists"("mood_id");

-- CreateIndex
CREATE INDEX "playlists_genre_id_idx" ON "playlists"("genre_id");

-- CreateIndex
CREATE INDEX "playlist_tracks_track_id_idx" ON "playlist_tracks"("track_id");

-- CreateIndex
CREATE UNIQUE INDEX "playlist_tracks_playlist_id_rank_key" ON "playlist_tracks"("playlist_id", "rank");

-- CreateIndex
CREATE INDEX "artist_follows_artist_id_created_at_idx" ON "artist_follows"("artist_id", "created_at");

-- CreateIndex
CREATE INDEX "artist_follows_user_id_created_at_idx" ON "artist_follows"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "user_follows_followee_id_idx" ON "user_follows"("followee_id");

-- CreateIndex
CREATE INDEX "downloads_user_id_status_idx" ON "downloads"("user_id", "status");

-- CreateIndex
CREATE INDEX "downloads_track_id_idx" ON "downloads"("track_id");

-- CreateIndex
CREATE INDEX "downloads_license_expires_at_idx" ON "downloads"("license_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "downloads_device_id_track_id_key" ON "downloads"("device_id", "track_id");

-- CreateIndex
CREATE INDEX "search_history_user_id_created_at_idx" ON "search_history"("user_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "wrapped_reports_user_id_year_key" ON "wrapped_reports"("user_id", "year");

-- CreateIndex
CREATE INDEX "comments_track_id_status_created_at_idx" ON "comments"("track_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "comments_video_id_status_created_at_idx" ON "comments"("video_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "comments_root_id_created_at_idx" ON "comments"("root_id", "created_at");

-- CreateIndex
CREATE INDEX "comments_parent_id_idx" ON "comments"("parent_id");

-- CreateIndex
CREATE INDEX "comments_as_artist_id_idx" ON "comments"("as_artist_id");

-- CreateIndex
CREATE INDEX "comments_user_id_created_at_idx" ON "comments"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "comment_likes_comment_id_idx" ON "comment_likes"("comment_id");

-- CreateIndex
CREATE UNIQUE INDEX "shares_short_code_key" ON "shares"("short_code");

-- CreateIndex
CREATE INDEX "shares_target_type_target_id_created_at_idx" ON "shares"("target_type", "target_id", "created_at");

-- CreateIndex
CREATE INDEX "shares_user_id_idx" ON "shares"("user_id");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_campaign_id_idx" ON "notifications"("campaign_id");

-- CreateIndex
CREATE INDEX "notification_deliveries_notification_id_idx" ON "notification_deliveries"("notification_id");

-- CreateIndex
CREATE INDEX "notification_deliveries_status_created_at_idx" ON "notification_deliveries"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "push_tokens_token_key" ON "push_tokens"("token");

-- CreateIndex
CREATE INDEX "push_tokens_user_id_idx" ON "push_tokens"("user_id");

-- CreateIndex
CREATE INDEX "push_tokens_device_id_idx" ON "push_tokens"("device_id");

-- CreateIndex
CREATE INDEX "push_campaigns_status_scheduled_at_idx" ON "push_campaigns"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "play_events_user_id_occurred_at_idx" ON "play_events"("user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "play_events_track_id_occurred_at_idx" ON "play_events"("track_id", "occurred_at");

-- CreateIndex
CREATE INDEX "play_events_occurred_at_idx" ON "play_events" USING BRIN ("occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "play_events_client_event_id_occurred_at_key" ON "play_events"("client_event_id", "occurred_at");

-- CreateIndex
CREATE INDEX "daily_track_stats_track_id_date_idx" ON "daily_track_stats"("track_id", "date");

-- CreateIndex
CREATE INDEX "daily_artist_stats_artist_id_date_idx" ON "daily_artist_stats"("artist_id", "date");

-- CreateIndex
CREATE INDEX "charts_period_period_start_idx" ON "charts"("period", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "charts_period_genre_id_country_code_period_start_key" ON "charts"("period", "genre_id", "country_code", "period_start");

-- CreateIndex
CREATE INDEX "chart_entries_track_id_idx" ON "chart_entries"("track_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_templates_code_key" ON "contract_templates"("code");

-- CreateIndex
CREATE UNIQUE INDEX "contract_versions_template_id_version_key" ON "contract_versions"("template_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "contract_version_texts_version_id_locale_key" ON "contract_version_texts"("version_id", "locale");

-- CreateIndex
CREATE INDEX "contract_signatures_signer_user_id_idx" ON "contract_signatures"("signer_user_id");

-- CreateIndex
CREATE INDEX "contract_signatures_artist_id_idx" ON "contract_signatures"("artist_id");

-- CreateIndex
CREATE INDEX "contract_signatures_label_id_idx" ON "contract_signatures"("label_id");

-- CreateIndex
CREATE INDEX "contract_signatures_version_id_idx" ON "contract_signatures"("version_id");

-- CreateIndex
CREATE INDEX "contract_signatures_pdf_asset_id_idx" ON "contract_signatures"("pdf_asset_id");

-- CreateIndex
CREATE INDEX "contract_signatures_otp_code_id_idx" ON "contract_signatures"("otp_code_id");

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_key" ON "plans"("code");

-- CreateIndex
CREATE INDEX "plan_prices_plan_id_is_active_idx" ON "plan_prices"("plan_id", "is_active");

-- CreateIndex
CREATE INDEX "subscriptions_user_id_status_idx" ON "subscriptions"("user_id", "status");

-- CreateIndex
CREATE INDEX "subscriptions_status_current_period_end_idx" ON "subscriptions"("status", "current_period_end");

-- CreateIndex
CREATE INDEX "subscriptions_plan_id_idx" ON "subscriptions"("plan_id");

-- CreateIndex
CREATE INDEX "subscriptions_plan_price_id_idx" ON "subscriptions"("plan_price_id");

-- CreateIndex
CREATE INDEX "subscriptions_payment_method_id_idx" ON "subscriptions"("payment_method_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_provider_external_subscription_id_key" ON "subscriptions"("provider", "external_subscription_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_members_invite_token_hash_key" ON "subscription_members"("invite_token_hash");

-- CreateIndex
CREATE INDEX "subscription_members_user_id_status_idx" ON "subscription_members"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_members_subscription_id_user_id_key" ON "subscription_members"("subscription_id", "user_id");

-- CreateIndex
CREATE INDEX "subscription_events_subscription_id_created_at_idx" ON "subscription_events"("subscription_id", "created_at");

-- CreateIndex
CREATE INDEX "payment_methods_user_id_status_idx" ON "payment_methods"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "payments_order_ref_key" ON "payments"("order_ref");

-- CreateIndex
CREATE INDEX "payments_user_id_created_at_idx" ON "payments"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "payments_status_created_at_idx" ON "payments"("status", "created_at");

-- CreateIndex
CREATE INDEX "payments_subscription_id_idx" ON "payments"("subscription_id");

-- CreateIndex
CREATE INDEX "payments_advertiser_id_idx" ON "payments"("advertiser_id");

-- CreateIndex
CREATE INDEX "payments_payment_method_id_idx" ON "payments"("payment_method_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_provider_transaction_id_key" ON "payments"("provider", "provider_transaction_id");

-- CreateIndex
CREATE INDEX "payment_provider_transactions_payment_id_idx" ON "payment_provider_transactions"("payment_id");

-- CreateIndex
CREATE INDEX "payment_provider_transactions_provider_state_create_time_idx" ON "payment_provider_transactions"("provider", "state", "create_time");

-- CreateIndex
CREATE UNIQUE INDEX "payment_provider_transactions_provider_provider_transaction_key" ON "payment_provider_transactions"("provider", "provider_transaction_id");

-- CreateIndex
CREATE INDEX "revenue_recognitions_period_month_idx" ON "revenue_recognitions"("period_month");

-- CreateIndex
CREATE INDEX "revenue_recognitions_royalty_input_id_idx" ON "revenue_recognitions"("royalty_input_id");

-- CreateIndex
CREATE UNIQUE INDEX "revenue_recognitions_payment_id_period_month_key" ON "revenue_recognitions"("payment_id", "period_month");

-- CreateIndex
CREATE INDEX "payment_events_payment_id_idx" ON "payment_events"("payment_id");

-- CreateIndex
CREATE INDEX "payment_events_provider_created_at_idx" ON "payment_events"("provider", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_events_provider_external_event_id_key" ON "payment_events"("provider", "external_event_id");

-- CreateIndex
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_keys_scope_key_key" ON "idempotency_keys"("scope", "key");

-- CreateIndex
CREATE INDEX "refunds_payment_id_idx" ON "refunds"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_provider_provider_refund_id_key" ON "refunds"("provider", "provider_refund_id");

-- CreateIndex
CREATE INDEX "fiscal_receipts_payment_id_idx" ON "fiscal_receipts"("payment_id");

-- CreateIndex
CREATE INDEX "fiscal_receipts_refund_id_idx" ON "fiscal_receipts"("refund_id");

-- CreateIndex
CREATE INDEX "fiscal_receipts_status_created_at_idx" ON "fiscal_receipts"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "promo_codes_code_key" ON "promo_codes"("code");

-- CreateIndex
CREATE INDEX "promo_redemptions_user_id_idx" ON "promo_redemptions"("user_id");

-- CreateIndex
CREATE INDEX "promo_redemptions_payment_id_idx" ON "promo_redemptions"("payment_id");

-- CreateIndex
CREATE INDEX "promo_redemptions_subscription_id_idx" ON "promo_redemptions"("subscription_id");

-- CreateIndex
CREATE UNIQUE INDEX "promo_redemptions_promo_code_id_user_id_redemption_number_key" ON "promo_redemptions"("promo_code_id", "user_id", "redemption_number");

-- CreateIndex
CREATE INDEX "student_verifications_user_id_status_idx" ON "student_verifications"("user_id", "status");

-- CreateIndex
CREATE INDEX "student_verifications_document_asset_id_idx" ON "student_verifications"("document_asset_id");

-- CreateIndex
CREATE INDEX "advertiser_members_user_id_idx" ON "advertiser_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "advertiser_members_advertiser_id_user_id_key" ON "advertiser_members"("advertiser_id", "user_id");

-- CreateIndex
CREATE INDEX "ad_campaigns_status_starts_at_ends_at_idx" ON "ad_campaigns"("status", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "ad_campaigns_advertiser_id_idx" ON "ad_campaigns"("advertiser_id");

-- CreateIndex
CREATE INDEX "ad_creatives_campaign_id_status_idx" ON "ad_creatives"("campaign_id", "status");

-- CreateIndex
CREATE INDEX "ad_creatives_asset_id_idx" ON "ad_creatives"("asset_id");

-- CreateIndex
CREATE INDEX "ad_impressions_campaign_id_occurred_at_idx" ON "ad_impressions"("campaign_id", "occurred_at");

-- CreateIndex
CREATE INDEX "ad_impressions_creative_id_occurred_at_idx" ON "ad_impressions"("creative_id", "occurred_at");

-- CreateIndex
CREATE INDEX "ad_impressions_user_id_occurred_at_idx" ON "ad_impressions"("user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "ad_clicks_campaign_id_occurred_at_idx" ON "ad_clicks"("campaign_id", "occurred_at");

-- CreateIndex
CREATE INDEX "daily_ad_stats_creative_id_date_idx" ON "daily_ad_stats"("creative_id", "date");

-- CreateIndex
CREATE INDEX "daily_ad_stats_campaign_id_date_idx" ON "daily_ad_stats"("campaign_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "royalty_periods_approved_run_id_key" ON "royalty_periods"("approved_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "royalty_periods_period_start_key" ON "royalty_periods"("period_start");

-- CreateIndex
CREATE INDEX "royalty_revenue_inputs_period_id_idx" ON "royalty_revenue_inputs"("period_id");

-- CreateIndex
CREATE UNIQUE INDEX "royalty_calculation_runs_period_id_run_number_key" ON "royalty_calculation_runs"("period_id", "run_number");

-- CreateIndex
CREATE INDEX "royalty_track_totals_track_id_idx" ON "royalty_track_totals"("track_id");

-- CreateIndex
CREATE INDEX "royalty_holds_track_id_valid_from_idx" ON "royalty_holds"("track_id", "valid_from");

-- CreateIndex
CREATE INDEX "royalty_holds_claim_id_idx" ON "royalty_holds"("claim_id");

-- CreateIndex
CREATE INDEX "royalty_statements_period_id_idx" ON "royalty_statements"("period_id");

-- CreateIndex
CREATE INDEX "royalty_statements_artist_id_idx" ON "royalty_statements"("artist_id");

-- CreateIndex
CREATE INDEX "royalty_statements_label_id_idx" ON "royalty_statements"("label_id");

-- CreateIndex
CREATE INDEX "royalty_statements_pdf_asset_id_idx" ON "royalty_statements"("pdf_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "royalty_statements_run_id_holder_type_artist_id_label_id_key" ON "royalty_statements"("run_id", "holder_type", "artist_id", "label_id");

-- CreateIndex
CREATE INDEX "royalty_statement_lines_track_id_idx" ON "royalty_statement_lines"("track_id");

-- CreateIndex
CREATE INDEX "royalty_statement_lines_split_id_idx" ON "royalty_statement_lines"("split_id");

-- CreateIndex
CREATE UNIQUE INDEX "royalty_statement_lines_statement_id_track_id_split_id_key" ON "royalty_statement_lines"("statement_id", "track_id", "split_id");

-- CreateIndex
CREATE INDEX "ledger_entries_artist_id_created_at_idx" ON "ledger_entries"("artist_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entries_label_id_created_at_idx" ON "ledger_entries"("label_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entries_statement_id_idx" ON "ledger_entries"("statement_id");

-- CreateIndex
CREATE INDEX "ledger_entries_payout_request_id_idx" ON "ledger_entries"("payout_request_id");

-- CreateIndex
CREATE INDEX "ledger_entries_payout_id_idx" ON "ledger_entries"("payout_id");

-- CreateIndex
CREATE INDEX "ledger_entries_royalty_hold_id_idx" ON "ledger_entries"("royalty_hold_id");

-- CreateIndex
CREATE INDEX "payout_accounts_artist_id_idx" ON "payout_accounts"("artist_id");

-- CreateIndex
CREATE INDEX "payout_accounts_label_id_idx" ON "payout_accounts"("label_id");

-- CreateIndex
CREATE INDEX "payout_requests_status_created_at_idx" ON "payout_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "payout_requests_artist_id_idx" ON "payout_requests"("artist_id");

-- CreateIndex
CREATE INDEX "payout_requests_label_id_idx" ON "payout_requests"("label_id");

-- CreateIndex
CREATE INDEX "payout_requests_payout_account_id_idx" ON "payout_requests"("payout_account_id");

-- CreateIndex
CREATE INDEX "payouts_status_created_at_idx" ON "payouts"("status", "created_at");

-- CreateIndex
CREATE INDEX "payouts_artist_id_idx" ON "payouts"("artist_id");

-- CreateIndex
CREATE INDEX "payouts_label_id_idx" ON "payouts"("label_id");

-- CreateIndex
CREATE INDEX "payouts_payout_request_id_idx" ON "payouts"("payout_request_id");

-- CreateIndex
CREATE INDEX "payouts_payout_account_id_idx" ON "payouts"("payout_account_id");

-- CreateIndex
CREATE INDEX "home_layout_sections_is_active_position_idx" ON "home_layout_sections"("is_active", "position");

-- CreateIndex
CREATE INDEX "featured_items_slot_starts_at_ends_at_idx" ON "featured_items"("slot", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "featured_items_target_type_target_id_idx" ON "featured_items"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "featured_items_image_asset_id_idx" ON "featured_items"("image_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "cms_pages_slug_key" ON "cms_pages"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "cms_page_contents_page_id_locale_key" ON "cms_page_contents"("page_id", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "translation_overrides_namespace_key_locale_key" ON "translation_overrides"("namespace", "key", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "app_versions_platform_key" ON "app_versions"("platform");

-- CreateIndex
CREATE UNIQUE INDEX "support_tickets_number_key" ON "support_tickets"("number");

-- CreateIndex
CREATE INDEX "support_tickets_status_priority_created_at_idx" ON "support_tickets"("status", "priority", "created_at");

-- CreateIndex
CREATE INDEX "support_tickets_assigned_to_id_status_idx" ON "support_tickets"("assigned_to_id", "status");

-- CreateIndex
CREATE INDEX "support_tickets_user_id_idx" ON "support_tickets"("user_id");

-- CreateIndex
CREATE INDEX "ticket_messages_ticket_id_created_at_idx" ON "ticket_messages"("ticket_id", "created_at");

-- CreateIndex
CREATE INDEX "ticket_messages_author_user_id_idx" ON "ticket_messages"("author_user_id");

-- CreateIndex
CREATE INDEX "bulk_import_jobs_status_created_at_idx" ON "bulk_import_jobs"("status", "created_at");

-- CreateIndex
CREATE INDEX "bulk_import_jobs_file_asset_id_idx" ON "bulk_import_jobs"("file_asset_id");

-- CreateIndex
CREATE INDEX "bulk_import_rows_job_id_status_idx" ON "bulk_import_rows"("job_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "bulk_import_rows_job_id_row_number_key" ON "bulk_import_rows"("job_id", "row_number");

-- CreateIndex
CREATE INDEX "entity_changes_entity_type_entity_id_created_at_idx" ON "entity_changes"("entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "entity_changes_actor_user_id_created_at_idx" ON "entity_changes"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "entity_merges_entity_type_target_id_idx" ON "entity_merges"("entity_type", "target_id");

-- CreateIndex
CREATE UNIQUE INDEX "feature_flags_key_key" ON "feature_flags"("key");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_created_at_idx" ON "audit_logs"("entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_avatar_asset_id_fkey" FOREIGN KEY ("avatar_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_identities" ADD CONSTRAINT "auth_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_impersonation_id_fkey" FOREIGN KEY ("impersonation_id") REFERENCES "impersonation_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mfa_factors" ADD CONSTRAINT "mfa_factors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mfa_recovery_codes" ADD CONSTRAINT "mfa_recovery_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_logs" ADD CONSTRAINT "sms_logs_otp_code_id_fkey" FOREIGN KEY ("otp_code_id") REFERENCES "otp_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_bans" ADD CONSTRAINT "user_bans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_admin_role_id_fkey" FOREIGN KEY ("admin_role_id") REFERENCES "admin_roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_role_assignments" ADD CONSTRAINT "admin_role_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_role_assignments" ADD CONSTRAINT "admin_role_assignments_admin_role_id_fkey" FOREIGN KEY ("admin_role_id") REFERENCES "admin_roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artists" ADD CONSTRAINT "artists_avatar_asset_id_fkey" FOREIGN KEY ("avatar_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artists" ADD CONSTRAINT "artists_banner_asset_id_fkey" FOREIGN KEY ("banner_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_members" ADD CONSTRAINT "artist_members_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_members" ADD CONSTRAINT "artist_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_events" ADD CONSTRAINT "artist_events_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labels" ADD CONSTRAINT "labels_logo_asset_id_fkey" FOREIGN KEY ("logo_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labels" ADD CONSTRAINT "labels_banner_asset_id_fkey" FOREIGN KEY ("banner_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_members" ADD CONSTRAINT "label_members_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_members" ADD CONSTRAINT "label_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_artists" ADD CONSTRAINT "label_artists_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_artists" ADD CONSTRAINT "label_artists_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_invitations" ADD CONSTRAINT "label_invitations_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_invitations" ADD CONSTRAINT "label_invitations_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_applications" ADD CONSTRAINT "partner_applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_profile_claims" ADD CONSTRAINT "artist_profile_claims_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_profile_claims" ADD CONSTRAINT "artist_profile_claims_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genres" ADD CONSTRAINT "genres_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "genres"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "albums" ADD CONSTRAINT "albums_cover_asset_id_fkey" FOREIGN KEY ("cover_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "albums" ADD CONSTRAINT "albums_genre_id_fkey" FOREIGN KEY ("genre_id") REFERENCES "genres"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "albums" ADD CONSTRAINT "albums_owner_artist_id_fkey" FOREIGN KEY ("owner_artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "albums" ADD CONSTRAINT "albums_owner_label_id_fkey" FOREIGN KEY ("owner_label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "album_artists" ADD CONSTRAINT "album_artists_album_id_fkey" FOREIGN KEY ("album_id") REFERENCES "albums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "album_artists" ADD CONSTRAINT "album_artists_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_original_track_id_fkey" FOREIGN KEY ("original_track_id") REFERENCES "tracks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_genre_id_fkey" FOREIGN KEY ("genre_id") REFERENCES "genres"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_cover_asset_id_fkey" FOREIGN KEY ("cover_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_audio_asset_id_fkey" FOREIGN KEY ("audio_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_owner_artist_id_fkey" FOREIGN KEY ("owner_artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_owner_label_id_fkey" FOREIGN KEY ("owner_label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_artists" ADD CONSTRAINT "track_artists_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_artists" ADD CONSTRAINT "track_artists_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_credits" ADD CONSTRAINT "track_credits_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_credits" ADD CONSTRAINT "track_credits_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_rights_splits" ADD CONSTRAINT "track_rights_splits_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_rights_splits" ADD CONSTRAINT "track_rights_splits_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_rights_splits" ADD CONSTRAINT "track_rights_splits_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "release_tracks" ADD CONSTRAINT "release_tracks_album_id_fkey" FOREIGN KEY ("album_id") REFERENCES "albums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "release_tracks" ADD CONSTRAINT "release_tracks_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_revisions" ADD CONSTRAINT "track_revisions_entity_id_fkey" FOREIGN KEY ("entity_id") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_revisions" ADD CONSTRAINT "track_revisions_audio_asset_id_fkey" FOREIGN KEY ("audio_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_revisions" ADD CONSTRAINT "track_revisions_cover_asset_id_fkey" FOREIGN KEY ("cover_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_revisions" ADD CONSTRAINT "track_revisions_moderation_item_id_fkey" FOREIGN KEY ("moderation_item_id") REFERENCES "moderation_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "album_revisions" ADD CONSTRAINT "album_revisions_entity_id_fkey" FOREIGN KEY ("entity_id") REFERENCES "albums"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "album_revisions" ADD CONSTRAINT "album_revisions_cover_asset_id_fkey" FOREIGN KEY ("cover_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "album_revisions" ADD CONSTRAINT "album_revisions_moderation_item_id_fkey" FOREIGN KEY ("moderation_item_id") REFERENCES "moderation_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "release_availability" ADD CONSTRAINT "release_availability_album_id_fkey" FOREIGN KEY ("album_id") REFERENCES "albums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "release_availability" ADD CONSTRAINT "release_availability_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_moods" ADD CONSTRAINT "track_moods_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_moods" ADD CONSTRAINT "track_moods_mood_id_fkey" FOREIGN KEY ("mood_id") REFERENCES "moods"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_encryption_key_id_fkey" FOREIGN KEY ("encryption_key_id") REFERENCES "media_encryption_keys"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audio_fingerprint_matches" ADD CONSTRAINT "audio_fingerprint_matches_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audio_fingerprint_matches" ADD CONSTRAINT "audio_fingerprint_matches_matched_asset_id_fkey" FOREIGN KEY ("matched_asset_id") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lyrics" ADD CONSTRAINT "lyrics_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "videos" ADD CONSTRAINT "videos_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "videos" ADD CONSTRAINT "videos_original_asset_id_fkey" FOREIGN KEY ("original_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "videos" ADD CONSTRAINT "videos_thumbnail_asset_id_fkey" FOREIGN KEY ("thumbnail_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "videos" ADD CONSTRAINT "videos_owner_artist_id_fkey" FOREIGN KEY ("owner_artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "videos" ADD CONSTRAINT "videos_owner_label_id_fkey" FOREIGN KEY ("owner_label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_artists" ADD CONSTRAINT "video_artists_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "videos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_artists" ADD CONSTRAINT "video_artists_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ringtones" ADD CONSTRAINT "ringtones_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ringtones" ADD CONSTRAINT "ringtones_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ringtones" ADD CONSTRAINT "ringtones_audio_asset_id_fkey" FOREIGN KEY ("audio_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ringtone_downloads" ADD CONSTRAINT "ringtone_downloads_ringtone_id_fkey" FOREIGN KEY ("ringtone_id") REFERENCES "ringtones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ringtone_downloads" ADD CONSTRAINT "ringtone_downloads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_decisions" ADD CONSTRAINT "moderation_decisions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "moderation_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_decisions" ADD CONSTRAINT "moderation_decisions_reason_id_fkey" FOREIGN KEY ("reason_id") REFERENCES "moderation_reasons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_user_id_fkey" FOREIGN KEY ("reporter_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_moderation_item_id_fkey" FOREIGN KEY ("moderation_item_id") REFERENCES "moderation_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim_disputes" ADD CONSTRAINT "claim_disputes_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "copyright_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_likes" ADD CONSTRAINT "track_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_likes" ADD CONSTRAINT "track_likes_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "album_likes" ADD CONSTRAINT "album_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "album_likes" ADD CONSTRAINT "album_likes_album_id_fkey" FOREIGN KEY ("album_id") REFERENCES "albums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playlist_likes" ADD CONSTRAINT "playlist_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playlist_likes" ADD CONSTRAINT "playlist_likes_playlist_id_fkey" FOREIGN KEY ("playlist_id") REFERENCES "playlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_likes" ADD CONSTRAINT "video_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_likes" ADD CONSTRAINT "video_likes_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "videos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playlists" ADD CONSTRAINT "playlists_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playlists" ADD CONSTRAINT "playlists_cover_asset_id_fkey" FOREIGN KEY ("cover_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playlists" ADD CONSTRAINT "playlists_mood_id_fkey" FOREIGN KEY ("mood_id") REFERENCES "moods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playlists" ADD CONSTRAINT "playlists_genre_id_fkey" FOREIGN KEY ("genre_id") REFERENCES "genres"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playlist_tracks" ADD CONSTRAINT "playlist_tracks_playlist_id_fkey" FOREIGN KEY ("playlist_id") REFERENCES "playlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playlist_tracks" ADD CONSTRAINT "playlist_tracks_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_follows" ADD CONSTRAINT "artist_follows_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_follows" ADD CONSTRAINT "artist_follows_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_follows" ADD CONSTRAINT "user_follows_follower_id_fkey" FOREIGN KEY ("follower_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_follows" ADD CONSTRAINT "user_follows_followee_id_fkey" FOREIGN KEY ("followee_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "downloads" ADD CONSTRAINT "downloads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "downloads" ADD CONSTRAINT "downloads_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "downloads" ADD CONSTRAINT "downloads_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_history" ADD CONSTRAINT "search_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playback_states" ADD CONSTRAINT "playback_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wrapped_reports" ADD CONSTRAINT "wrapped_reports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "videos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_as_artist_id_fkey" FOREIGN KEY ("as_artist_id") REFERENCES "artists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_likes" ADD CONSTRAINT "comment_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_likes" ADD CONSTRAINT "comment_likes_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shares" ADD CONSTRAINT "shares_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "push_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_track_stats" ADD CONSTRAINT "daily_track_stats_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_artist_stats" ADD CONSTRAINT "daily_artist_stats_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chart_entries" ADD CONSTRAINT "chart_entries_chart_id_fkey" FOREIGN KEY ("chart_id") REFERENCES "charts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chart_entries" ADD CONSTRAINT "chart_entries_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_versions" ADD CONSTRAINT "contract_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "contract_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_version_texts" ADD CONSTRAINT "contract_version_texts_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "contract_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_signatures" ADD CONSTRAINT "contract_signatures_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "contract_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_signatures" ADD CONSTRAINT "contract_signatures_signer_user_id_fkey" FOREIGN KEY ("signer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_signatures" ADD CONSTRAINT "contract_signatures_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_signatures" ADD CONSTRAINT "contract_signatures_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_prices" ADD CONSTRAINT "plan_prices_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_price_id_fkey" FOREIGN KEY ("plan_price_id") REFERENCES "plan_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_members" ADD CONSTRAINT "subscription_members_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_members" ADD CONSTRAINT "subscription_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_methods" ADD CONSTRAINT "payment_methods_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_advertiser_id_fkey" FOREIGN KEY ("advertiser_id") REFERENCES "advertisers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_provider_transactions" ADD CONSTRAINT "payment_provider_transactions_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_recognitions" ADD CONSTRAINT "revenue_recognitions_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_recognitions" ADD CONSTRAINT "revenue_recognitions_royalty_input_id_fkey" FOREIGN KEY ("royalty_input_id") REFERENCES "royalty_revenue_inputs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_receipts" ADD CONSTRAINT "fiscal_receipts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_receipts" ADD CONSTRAINT "fiscal_receipts_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_promo_code_id_fkey" FOREIGN KEY ("promo_code_id") REFERENCES "promo_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_verifications" ADD CONSTRAINT "student_verifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advertiser_members" ADD CONSTRAINT "advertiser_members_advertiser_id_fkey" FOREIGN KEY ("advertiser_id") REFERENCES "advertisers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advertiser_members" ADD CONSTRAINT "advertiser_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_campaigns" ADD CONSTRAINT "ad_campaigns_advertiser_id_fkey" FOREIGN KEY ("advertiser_id") REFERENCES "advertisers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_creatives" ADD CONSTRAINT "ad_creatives_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "ad_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_creatives" ADD CONSTRAINT "ad_creatives_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_ad_stats" ADD CONSTRAINT "daily_ad_stats_creative_id_fkey" FOREIGN KEY ("creative_id") REFERENCES "ad_creatives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_periods" ADD CONSTRAINT "royalty_periods_approved_run_id_fkey" FOREIGN KEY ("approved_run_id") REFERENCES "royalty_calculation_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_revenue_inputs" ADD CONSTRAINT "royalty_revenue_inputs_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "royalty_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_calculation_runs" ADD CONSTRAINT "royalty_calculation_runs_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "royalty_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_track_totals" ADD CONSTRAINT "royalty_track_totals_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "royalty_calculation_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_track_totals" ADD CONSTRAINT "royalty_track_totals_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_holds" ADD CONSTRAINT "royalty_holds_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_holds" ADD CONSTRAINT "royalty_holds_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "copyright_claims"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_statements" ADD CONSTRAINT "royalty_statements_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "royalty_calculation_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_statements" ADD CONSTRAINT "royalty_statements_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "royalty_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_statements" ADD CONSTRAINT "royalty_statements_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_statements" ADD CONSTRAINT "royalty_statements_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_statement_lines" ADD CONSTRAINT "royalty_statement_lines_statement_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "royalty_statements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_statement_lines" ADD CONSTRAINT "royalty_statement_lines_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "royalty_statement_lines" ADD CONSTRAINT "royalty_statement_lines_split_id_fkey" FOREIGN KEY ("split_id") REFERENCES "track_rights_splits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_statement_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "royalty_statements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_payout_request_id_fkey" FOREIGN KEY ("payout_request_id") REFERENCES "payout_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_payout_id_fkey" FOREIGN KEY ("payout_id") REFERENCES "payouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_royalty_hold_id_fkey" FOREIGN KEY ("royalty_hold_id") REFERENCES "royalty_holds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_accounts" ADD CONSTRAINT "payout_accounts_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_accounts" ADD CONSTRAINT "payout_accounts_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_requests" ADD CONSTRAINT "payout_requests_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_requests" ADD CONSTRAINT "payout_requests_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_requests" ADD CONSTRAINT "payout_requests_payout_account_id_fkey" FOREIGN KEY ("payout_account_id") REFERENCES "payout_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_payout_request_id_fkey" FOREIGN KEY ("payout_request_id") REFERENCES "payout_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_payout_account_id_fkey" FOREIGN KEY ("payout_account_id") REFERENCES "payout_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cms_page_contents" ADD CONSTRAINT "cms_page_contents_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "cms_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_messages" ADD CONSTRAINT "ticket_messages_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_messages" ADD CONSTRAINT "ticket_messages_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulk_import_rows" ADD CONSTRAINT "bulk_import_rows_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "bulk_import_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

