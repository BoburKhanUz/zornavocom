/**
 * "Erta tinglash" (presale) studio klienti — `StudioApi` dan alohida (kichik, mustaqil modul).
 * Kontrakt: `@zornavo/shared` contracts/presale. Mock — faqat USE_MOCKS=true (dev/demo build).
 */
import { z } from 'zod';
import {
  presaleLabelDecisionSchema,
  presalePublicConfigSchema,
  presaleSalesDashboardSchema,
  presaleStudioViewSchema,
  type PresaleLabelDecision,
  type PresalePublicConfig,
  type PresaleSalesDashboard,
  type PresaleStudioView,
  type PresaleUpdate,
  type PresaleUpsert,
} from '@zornavo/shared';
import { createApiClient, publicEnv } from '@zornavo/panel-ui';

export interface StudioPresaleApi {
  config(): Promise<PresalePublicConfig>;
  byAlbum(albumId: string): Promise<PresaleStudioView | null>;
  create(body: PresaleUpsert): Promise<PresaleStudioView>;
  update(id: string, body: PresaleUpdate): Promise<PresaleStudioView>;
  submit(id: string): Promise<PresaleStudioView>;
  cancel(id: string, reason: string): Promise<PresaleStudioView>;
  dashboard(id: string): Promise<PresaleSalesDashboard>;
  artistList(): Promise<PresaleStudioView[]>;
  labelList(): Promise<PresaleStudioView[]>;
  labelDecide(id: string, body: PresaleLabelDecision): Promise<PresaleStudioView>;
}

function realPresaleApi(): StudioPresaleApi {
  const api = createApiClient({
    baseUrl: publicEnv.apiUrl,
    onUnauthorized: () => {
      if (typeof window !== 'undefined' && !location.pathname.startsWith('/login'))
        location.href = `/login?next=${encodeURIComponent(location.pathname)}&expired=1`;
    },
  });
  const id = encodeURIComponent;
  return {
    config: () => api.get('/presales/config', { schema: presalePublicConfigSchema }),
    byAlbum: async (albumId) =>
      (
        await api.get(`/studio/releases/${id(albumId)}/presale`, {
          schema: z.object({ presale: presaleStudioViewSchema.nullable() }),
        })
      ).presale,
    create: (body) => api.post('/studio/presales', body, { schema: presaleStudioViewSchema }),
    update: (pid, body) =>
      api.patch(`/studio/presales/${id(pid)}`, body, { schema: presaleStudioViewSchema }),
    submit: (pid) =>
      api.post(`/studio/presales/${id(pid)}/submit`, {}, { schema: presaleStudioViewSchema }),
    cancel: (pid, reason) =>
      api.post(
        `/studio/presales/${id(pid)}/cancel`,
        { reason },
        { schema: presaleStudioViewSchema },
      ),
    dashboard: (pid) =>
      api.get(`/studio/presales/${id(pid)}/dashboard`, { schema: presaleSalesDashboardSchema }),
    artistList: () =>
      api.get('/studio/artist/presales', { schema: z.array(presaleStudioViewSchema) }),
    labelList: () =>
      api.get('/studio/label/presales', { schema: z.array(presaleStudioViewSchema) }),
    labelDecide: (pid, body) =>
      api.post(
        `/studio/label/presales/${id(pid)}/decision`,
        presaleLabelDecisionSchema.parse(body),
        { schema: presaleStudioViewSchema },
      ),
  };
}

let instance: StudioPresaleApi | null = null;
export function getPresaleApi(): StudioPresaleApi {
  if (!instance) {
    if (process.env.ZORNAVO_MOCKS_COMPILED === 'true' && publicEnv.useMocks) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      instance = (require('./presale-mock') as typeof import('./presale-mock')).mockPresaleApi();
    } else {
      instance = realPresaleApi();
    }
  }
  return instance;
}

/** Albom holatlari: presale faqat hali chiqmagan relizga (API bilan bir xil qoida). */
export const PRESALE_ELIGIBLE_RELEASE = [
  'draft',
  'rejected',
  'in_review',
  'processing',
  'scheduled',
] as const;

/** Studio muharriri tekshiruvi (API ham tekshiradi; bu — tezkor ogohlantirish uchun). */
export function validatePresaleForm(
  f: { priceUzs: number; startsAt: string; premiereAt: string; rights: boolean },
  cfg: Pick<PresalePublicConfig, 'priceMinUzs' | 'priceMaxUzs' | 'windowMinDays' | 'windowMaxDays'>,
  now = Date.now(),
): ('price' | 'startsAt' | 'premiereAt' | 'window' | 'rights')[] {
  const errs: ('price' | 'startsAt' | 'premiereAt' | 'window' | 'rights')[] = [];
  if (!Number.isInteger(f.priceUzs) || f.priceUzs < cfg.priceMinUzs || f.priceUzs > cfg.priceMaxUzs)
    errs.push('price');
  const s = Date.parse(f.startsAt);
  const p = Date.parse(f.premiereAt);
  if (!Number.isFinite(s) || s < now - 60_000) errs.push('startsAt');
  if (!Number.isFinite(p) || p <= now) errs.push('premiereAt');
  if (Number.isFinite(s) && Number.isFinite(p)) {
    const days = (p - s) / 86_400_000;
    if (days < Math.max(cfg.windowMinDays, 1 / 24) || days > cfg.windowMaxDays) errs.push('window');
  }
  if (!f.rights) errs.push('rights');
  return errs;
}

export type PresaleFormError = ReturnType<typeof validatePresaleForm>[number];

/**
 * Qaysi xato inline ko'rinadi: narx chegaradan tashqarida bo'lsa — darhol (yozish paytida, bo'sh bo'lmasa yoki
 * maydon tegilgan bo'lsa); qolganlari — birinchi yuborishdan keyin. `blocked` — saqlash/yuborish tugmalari o'chiq.
 */
export function presaleFormState(
  errors: readonly PresaleFormError[],
  o: { submitted: boolean; priceTouched: boolean; priceText: string },
) {
  const visible = (k: PresaleFormError) =>
    errors.includes(k) &&
    (o.submitted || (k === 'price' && (o.priceTouched || o.priceText.trim() !== '')));
  return { visible, blocked: errors.includes('price') };
}

/** Tinglovchi saytining manzili (muxlislar havolasi uchun): `artist.zornavo.com` → `https://zornavo.com`. */
export function listenerWebOrigin(host: string, protocol = 'https:'): string {
  const h = host.toLowerCase();
  if (h.startsWith('localhost') || h.startsWith('127.0.0.1')) return 'http://localhost:3000';
  const base = h.replace(/^(artist|leybl|label)\./, '');
  const own = h === 'zornavo.com' || h.endsWith('.zornavo.com');
  return `${protocol}//${base === h && !own ? 'zornavo.com' : base}`;
}
