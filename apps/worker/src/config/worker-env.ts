import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { z } from 'zod';
import { WORKER_QUEUE_LIST, type WorkerQueueName } from '@zornavo/shared';
import { validateEnv as validateApiEnv, type Env as ApiEnv } from '../../../api/src/config/env.schema';

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const csv = z
  .string()
  .optional()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

/**
 * Faqat worker'ga tegishli muhit o'zgaruvchilari (API sxemasiga qo'shimcha). Yangi o'zgaruvchi qo'shilsa
 * root `.env.example` va `infra/prod/.env.prod.example` ga ham yozing.
 * Biznes qiymatlari (limitlar, saqlash muddatlari, sokin soatlar) bu yerda EMAS — `settings` jadvalida.
 */
export const workerEnvSchema = z.object({
  /** Umumiy parallel vazifalar soni (media'dan tashqari har bir navbat uchun). */
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  /** FFmpeg og'ir: media-processing navbati uchun alohida parallellik. */
  WORKER_MEDIA_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  /** Qaysi navbatlarni shu jarayon tinglaydi (vergul bilan). Bo'sh — hammasi. */
  WORKER_QUEUES: csv,
  /** Takroriy (cron) vazifalarni ro'yxatdan o'tkazish. Bir nechta replikada ham xavfsiz (idempotent upsert). */
  WORKER_SCHEDULER_ENABLED: bool(true),
  /** FFmpeg vaqtinchalik fayllari (prod: /work tmpfs/volume). */
  WORK_DIR: z.string().optional().transform((v) => v || tmpdir()),
  /** Prometheus /metrics va /health porti. */
  WORKER_METRICS_PORT: z.coerce.number().int().default(9464),
  FFMPEG_PATH: z.string().default('ffmpeg'),
  FFPROBE_PATH: z.string().default('ffprobe'),
  /** Chromaprint `fpcalc` (ixtiyoriy). Bo'lmasa ffmpeg'ning chromaprint muxeri ishlatiladi. */
  FPCALC_PATH: z.string().optional().default(''),
  /** Bitta ffmpeg/ffprobe jarayoni uchun maksimal vaqt (soniya). */
  MEDIA_PROCESS_TIMEOUT_SEC: z.coerce.number().int().min(10).default(3600),
  /** ClamAV daemon (clamd) TCP manzili. Bo'sh — skaner o'chiq (productionda taqiqlangan). */
  CLAMAV_HOST: z.string().optional().default(''),
  CLAMAV_PORT: z.coerce.number().int().default(3310),
  CLAMAV_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  /** HLS kalit havolasi bazasi (playlist'dagi `#EXT-X-KEY URI`). Bo'sh — `${API_PUBLIC_URL}/media/keys/`. */
  HLS_KEY_URI_BASE: z.string().optional().default(''),
  /** Meilisearch (API sxemasida faqat MEILI_MASTER_KEY bor). */
  MEILI_URL: z.string().url().default('http://localhost:7700'),
  /** Email (SMTP). Bo'sh SMTP_HOST — email kanali o'chiq (yetkazish `skipped`). */
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: bool(false),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASSWORD: z.string().optional().default(''),
  MAIL_FROM: z.string().default('Zornavo <no-reply@zornavo.com>'),
  /** Expo push API. EXPO_ACCESS_TOKEN — "Enhanced push security" yoqilgan bo'lsa majburiy. */
  EXPO_PUSH_URL: z.string().url().default('https://exp.host/--/api/v2/push/send'),
  EXPO_RECEIPTS_URL: z.string().url().default('https://exp.host/--/api/v2/push/getReceipts'),
  EXPO_ACCESS_TOKEN: z.string().optional().default(''),
  /** Email/push havolalari uchun ommaviy sayt manzili. */
  PUBLIC_WEB_URL: z.string().url().default('http://localhost:3000'),
  /** Shartnoma PDF shriftlari (Lotin + Kirill, o'zbekcha ʻ belgilari bilan). */
  PDF_FONT_REGULAR: z.string().default('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'),
  PDF_FONT_BOLD: z.string().default('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'),
});

export type WorkerEnv = z.infer<typeof workerEnvSchema> & { WORKER_QUEUE_SET: Set<WorkerQueueName> };
export type Env = ApiEnv & WorkerEnv;

/**
 * Worker'da HECH QACHON ishlatilmaydigan API sirlari (JWT, OTP, CDN imzo kaliti). Worker'ga ularni berish
 * shart emas (minimal huquq): berilmasa API sxemasi talabini qondirish uchun har ishga tushishda tasodifiy,
 * hech kimga ma'lum bo'lmagan qiymat qo'yiladi. Bu qiymatlar bilan hech narsa imzolanmaydi.
 */
const API_ONLY_SECRETS = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'OTP_SECRET', 'CDN_SIGNING_SECRET'] as const;

export function validateWorkerEnv(raw: Record<string, unknown>): Env {
  const shimmed: Record<string, unknown> = { ...raw };
  for (const key of API_ONLY_SECRETS) {
    if (!shimmed[key]) shimmed[key] = `worker-unused-${key.toLowerCase()}-${randomBytes(24).toString('hex')}`;
  }
  // Worker cookie yozmaydi va HTTP API bermaydi — API'ning HTTP'ga oid production tekshiruvlari unga tegishli emas.
  if (raw.NODE_ENV === 'production') {
    shimmed.COOKIE_SECURE = 'true';
    shimmed.SWAGGER_ENABLED = 'false';
    shimmed.TRUST_PROXY = 'false';
  }
  const api = validateApiEnv(shimmed);
  const parsed = workerEnvSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Worker muhit o'zgaruvchilari noto'g'ri:\n${issues}`);
  }
  const w = parsed.data;
  const unknownQueues = w.WORKER_QUEUES.filter((q) => !(WORKER_QUEUE_LIST as string[]).includes(q));
  if (unknownQueues.length) throw new Error(`WORKER_QUEUES: noma'lum navbat(lar): ${unknownQueues.join(', ')}`);
  if (api.NODE_ENV === 'production') {
    const problems: string[] = [];
    if (!w.CLAMAV_HOST) problems.push('CLAMAV_HOST: productionda antivirus skaneri majburiy');
    if (api.METRICS_ENABLED && api.METRICS_TOKEN.length < 32) problems.push('METRICS_TOKEN: productionda kamida 32 belgi');
    if (problems.length) throw new Error(`Worker muhit o'zgaruvchilari noto'g'ri:\n  - ${problems.join('\n  - ')}`);
  }
  const queueSet = new Set<WorkerQueueName>((w.WORKER_QUEUES.length ? w.WORKER_QUEUES : WORKER_QUEUE_LIST) as WorkerQueueName[]);
  return { ...api, ...w, WORKER_QUEUE_SET: queueSet };
}
