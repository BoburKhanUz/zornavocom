/**
 * Offline litsenziyani onlayn qayta tekshirish: oraliq `offline_recheck_days` ochiq sozlamasidan (admin panelda
 * o'zgartiriladi, kodga yozilmaydi). Oxirgi muvaffaqiyatli tekshiruvdan shu muddat o'tsa offline ijro to'xtaydi
 * (`store.licenseState` → `recheck_required`); muddatning yarmi o'tganda ilova oldinga chiqqanda / tarmoq qaytganda
 * fon rejimida `POST /downloads/validate` chaqiriladi.
 */
import { useClientConfig } from '@/features/listener/clientConfig';

export const DEFAULT_OFFLINE_RECHECK_DAYS = 7;
const DAY_MS = 24 * 3600_000;

/** `settings.offline_recheck_days` → kun (1..90 butun; noto'g'ri/yo'q qiymat — standart). */
export function parseRecheckDays(settings: Record<string, unknown> | null | undefined): number {
  const v = settings?.offline_recheck_days;
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_OFFLINE_RECHECK_DAYS;
  return Math.min(90, Math.max(1, Math.round(v)));
}

export const offlineRecheckMs = (): number =>
  parseRecheckDays(useClientConfig.getState().settings as Record<string, unknown>) * DAY_MS;

export interface RecheckSchedulerDeps {
  isDue(): boolean;
  validate(): Promise<void>;
  appState: { addEventListener(type: 'change', l: (s: string) => void): { remove(): void } };
  netInfo: { addEventListener(l: (s: { isConnected: boolean | null }) => void): () => void };
  now?: () => number;
  /** Urinishlar orasidagi minimal vaqt (ms). */
  minIntervalMs?: number;
}

/** Ilova oldinga chiqqanda yoki tarmoq qaytganda, tekshiruv vaqti kelgan bo'lsa — bitta tekshiruv (throttled). */
export function scheduleOfflineRecheck(deps: RecheckSchedulerDeps): () => void {
  const now = deps.now ?? Date.now;
  const minInterval = deps.minIntervalMs ?? 60_000;
  let last = -Infinity;
  let running = false;
  const maybe = () => {
    if (running || now() - last < minInterval || !deps.isDue()) return;
    running = true;
    last = now();
    void deps.validate().finally(() => {
      running = false;
    });
  };
  const sub = deps.appState.addEventListener('change', (s) => s === 'active' && maybe());
  let wasConnected: boolean | null = null;
  const unsubNet = deps.netInfo.addEventListener(({ isConnected }) => {
    if (isConnected && wasConnected === false) maybe();
    wasConnected = isConnected;
  });
  return () => {
    sub.remove();
    unsubNet();
  };
}
