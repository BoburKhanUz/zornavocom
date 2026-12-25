import { z } from 'zod';
import {
  PRESALE_CHANNELS_ANDROID_APK,
  PRESALE_CHANNELS_ANDROID_PLAY,
  PRESALE_CHANNELS_IOS,
} from '@zornavo/shared';

const storeProduct = z.object({
  productId: z.string().min(1).max(150),
  priceUzs: z.number().int().positive(),
});

/**
 * "Erta tinglash" va oqim himoyasi sozlamalari — `SETTINGS` registriga qo'shiladi (settings.registry.ts).
 * Alohida faylda: boshqa modullar registrni o'zgartirganda to'qnashuv bo'lmasin. Hammasi admin panelda tahrirlanadi.
 */
export const PRESALE_SETTINGS = {
  /** Funksiya yoqilganmi (standart o'chiq — pilot artistlar bilan yoqiladi). */
  presale_enabled: { schema: z.boolean(), default: false, public: true },
  /** Narx chegaralari (so'm). */
  presale_price_min: {
    schema: z.number().int().min(100).max(10_000_000),
    default: 5000,
    public: true,
  },
  presale_price_max: {
    schema: z.number().int().min(100).max(10_000_000),
    default: 50_000,
    public: true,
  },
  presale_price_default: {
    schema: z.number().int().min(100).max(10_000_000),
    default: 10_000,
    public: true,
  },
  /** Platforma komissiyasi (%), to'lov tizimi haqi alohida. */
  presale_commission_percent: { schema: z.number().min(0).max(100), default: 15, public: true },
  /** Sotuv oynasi (startsAt → premiereAt): minimal va maksimal kunlar. */
  presale_window_min_days: { schema: z.number().int().min(0).max(60), default: 1, public: true },
  presale_window_max_days: { schema: z.number().int().min(1).max(90), default: 30, public: true },
  /** Mahalliy provayderlar (Click/Payme/Uzum/Octo) hold'i: chargeback/qaytarish oynasi — sotuvdan keyin shuncha kun artist balansida "hold". */
  presale_payout_hold_days: {
    schema: z.number().int().min(0).max(120),
    default: 14,
    public: false,
  },
  /**
   * Do'kon kanallari hold'i (kun): artistga pul platforma do'kondan pulni haqiqatan olgandan keyin chiqadi.
   * Apple — Apple fiskal oyi tugagach ~45 kun ichida to'laydi (eng yomon holat sotuvdan ~76 kun);
   * Google Play — sotuv oyidan keyingi oyning ~15-sanasida (eng yomon holat ~46 kun). Pul bilan bog'liq — to'rt ko'z.
   */
  presale_payout_hold_days_apple: {
    schema: z.number().int().min(0).max(180),
    default: 76,
    public: false,
  },
  presale_payout_hold_days_google: {
    schema: z.number().int().min(0).max(180),
    default: 46,
    public: false,
  },
  /** Preview uzunligi (soniya) — worker shu uzunlikda alohida shifrlangan HLS tayyorlaydi. */
  presale_preview_seconds: { schema: z.number().int().min(10).max(90), default: 30, public: true },
  /** Premium foydalanuvchiga chegirma (%), 0 — yo'q. */
  presale_premium_discount_percent: {
    schema: z.number().int().min(0).max(90),
    default: 0,
    public: true,
  },
  /** Ko'proq to'lash: narxning necha baravarigacha. */
  presale_pay_more_max_multiplier: {
    schema: z.number().int().min(1).max(100),
    default: 10,
    public: true,
  },
  /** Mobil ilovada sotib olish kanali (platforma bo'yicha). Web — har doim mahalliy provayderlar. */
  presale_channel_ios: {
    schema: z.enum(PRESALE_CHANNELS_IOS),
    default: 'apple_iap' as (typeof PRESALE_CHANNELS_IOS)[number],
    public: true,
  },
  presale_channel_android_play: {
    schema: z.enum(PRESALE_CHANNELS_ANDROID_PLAY),
    default: 'google_play' as (typeof PRESALE_CHANNELS_ANDROID_PLAY)[number],
    public: true,
  },
  presale_channel_android_apk: {
    schema: z.enum(PRESALE_CHANNELS_ANDROID_APK),
    default: 'local' as (typeof PRESALE_CHANNELS_ANDROID_APK)[number],
    public: true,
  },
  /**
   * Do'kon mahsulotlari (narx pog'onalari): App Store Connect / Play Console'da oldindan yaratiladi (consumable).
   * Presale narxiga teng yoki undan katta eng arzon pog'ona tanlanadi.
   */
  presale_store_products: {
    schema: z.object({
      ios: z.array(storeProduct).max(50),
      android: z.array(storeProduct).max(50),
    }),
    default: { ios: [], android: [] } as {
      ios: { productId: string; priceUzs: number }[];
      android: { productId: string; priceUzs: number }[];
    },
    public: false,
  },
  /** Do'kon komissiyasi taxmini (%) — artist ledger'ida `store_fee` sifatida ushlanadi. */
  presale_store_fee_percent: { schema: z.number().min(0).max(50), default: 30, public: false },
  /** Premyera shuncha kundan ko'p kechiksa (yoki bekor qilinsa) — avtomatik qaytarish. */
  presale_auto_refund_delay_days: {
    schema: z.number().int().min(1).max(60),
    default: 7,
    public: false,
  },
  /** Anti-fraud: bir foydalanuvchi / bir qurilmadan soatiga checkout urinishlari. */
  presale_velocity_per_hour: {
    schema: z.number().int().min(1).max(100),
    default: 5,
    public: false,
  },
  presale_velocity_per_device_per_hour: {
    schema: z.number().int().min(1).max(200),
    default: 10,
    public: false,
  },

  /**
   * Fiskal chek pozitsiyasi (raqamli kontent). Bo'sh `ikpuCode` — `billing_fiscal` dagi IKPU/qadoq/QQS ishlatiladi,
   * faqat nom shu yerdan. IKPU va agent belgisi soliq maslahatchisi bilan tasdiqlanadi (docs/PRESALE.md).
   */
  presale_fiscal: {
    schema: z.object({
      ikpuCode: z.string().regex(/^(\d{17})?$/),
      packageCode: z.string().max(20),
      vatPercent: z.number().int().min(0).max(100).nullable(),
      title: z.record(z.string(), z.string()),
    }),
    default: {
      ikpuCode: '',
      packageCode: '',
      vatPercent: null,
      title: {
        'uz-Latn': 'ZoʻrNavo: erta tinglash (raqamli kontent)',
        ru: 'ZoʻrNavo: ранний доступ (цифровой контент)',
      },
    } as {
      ikpuCode: string;
      packageCode: string;
      vatPercent: number | null;
      title: Record<string, string>;
    },
    public: false,
  },

  // ----- Oqim himoyasi (AES-128 HLS kalitlari) — docs/PRESALE.md "Kontent himoyasi" -----
  /** Kalit tokeni talab qilinadigan treklar: `presale` — premyeradan oldingi presale treklari, `all` — barcha treklar. */
  stream_key_token_mode: {
    schema: z.enum(['presale', 'all']),
    default: 'presale' as 'presale' | 'all',
    public: false,
  },
  /** Kalit tokeni amal qilish muddati (soniya); player muddati tugashidan oldin yangilaydi. */
  stream_key_token_ttl_sec: {
    schema: z.number().int().min(30).max(3600),
    default: 300,
    public: false,
  },
  /** Bir foydalanuvchi bir trek uchun daqiqasiga nechta kalit so'rovi. */
  stream_key_rate_per_minute: {
    schema: z.number().int().min(3).max(600),
    default: 30,
    public: false,
  },
  /** Presale treklari: imzolangan playlist/segment URL muddati (soniya). */
  stream_presale_url_ttl_sec: {
    schema: z.number().int().min(30).max(3600),
    default: 120,
    public: false,
  },
  /** Presale: bir akkaunt bir vaqtda nechta qurilmada tinglaydi. */
  stream_presale_max_devices: {
    schema: z.number().int().min(1).max(10),
    default: 2,
    public: false,
  },
  /** Anomaliya: bir akkaunt sutkada shuncha qurilma/IP dan presale kalit so'rasa — admin uchun fraud flag. */
  stream_key_anomaly_threshold: {
    schema: z.number().int().min(2).max(100),
    default: 5,
    public: false,
  },
} as const;
