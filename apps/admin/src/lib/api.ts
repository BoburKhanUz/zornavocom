/**
 * Admin API klienti. Haqiqiy rejimda barcha so'rovlar httpOnly cookie (credentials: 'include'),
 * `X-Auth-Transport: cookie` va X-CSRF-Token bilan yuboriladi; tokenlar JS'ga hech qachon tushmaydi.
 * Muhim amallar sessiyaga bog'liq step-up talab qiladi: API `403 STEP_UP_REQUIRED` qaytarsa
 * StepUpProvider TOTP so'raydi (POST /auth/step-up) va so'rov takrorlanadi. Ruxsatlar API'da tekshiriladi.
 * Mock rejim faqat USE_MOCKS=true bilan va faqat dev/demo build'larda (mock-api.ts).
 */
import {
  adminMeSchema,
  adminUserMfaSchema,
  mfaRecoveryStatusSchema,
  recoveryCodesSchema,
  MFA_RECOVERY_ENDPOINTS,
  type AdminMe,
  type AdminUserMfa,
  type ApprovalRequest,
  type FourEyesAction,
  type MfaRecoveryStatus,
  type PlatformSettings,
  type StepUpRequest,
} from '@zornavo/shared';
import { z } from 'zod';
import { createApiClient, publicEnv } from '@zornavo/panel-ui';
import type { resources } from './mock-api';
import type { Persona } from './mock-constants';

/** Foydalanuvchining faol sessiyasi (`GET /admin/users/:id` → `sessions`). */
export const adminUserSessionSchema = z.object({
  id: z.string(),
  platform: z.string().nullable().optional(),
  deviceName: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  countryCode: z.string().nullable().optional(),
  lastUsedAt: z.string(),
});
export type AdminUserSession = z.infer<typeof adminUserSessionSchema>;

/** Admin step-up omili: xodimda 2FA doim yoqilgan — TOTP yoki zaxira (tiklash) kod. */
export type AdminStepUpFactor = 'totp' | 'recovery';

/**
 * POST /auth/step-up tanasi (`stepUpSchema`). Zaxira kod ham `totp` usulida yuboriladi — API `mfaCodeField`
 * 6 xonali TOTP'ni ham, `abcd-efgh` zaxira kodni ham qabul qiladi (studio `stepUpBody` bilan bir xil).
 */
export function adminStepUpBody(code: string): StepUpRequest {
  return { method: 'totp', code: code.trim() };
}
import { contentApi, isContentResource, type ViewAsData } from './content-api';
import {
  approvalEnrolment,
  fromApiSettings,
  toApprovalRequest,
  type OneTimeEnrolment,
  type SettingChange,
  type SettingsUpdateResult,
} from './settings-map';

/** POST /auth/mfa/totp/setup javobi (QR uchun otpauthUrl; secret faqat ekranda ko'rsatiladi). */
export interface TotpSetup {
  secret: string;
  otpauthUrl: string;
}

export type ApprovalDecision = ApprovalRequest & { enrolment?: OneTimeEnrolment };

export type Resources = { [K in keyof typeof resources]: (typeof resources)[K] };
export type ResourceKey = keyof Resources;
export type Row<K extends ResourceKey> = Resources[K][number];

const ID_KEYS: Partial<Record<ResourceKey, string>> = {
  plans: 'code',
  promoCodes: 'code',
  flags: 'key',
  translations: 'key',
  ipAllowlist: 'cidr',
  services: 'name',
  queues: 'name',
  sms: 'provider',
  payees: 'name',
};
export const rowId = <K extends ResourceKey>(k: K, row: Row<K>): string =>
  String((row as Record<string, unknown>)[ID_KEYS[k] ?? 'id']);

export interface AdminApi {
  login(
    email: string,
    password: string,
    persona?: Persona,
    captchaToken?: string,
  ): Promise<{ mfaToken: string; mfaSetupRequired: boolean }>;
  verifyTotp(mfaToken: string, code: string): Promise<AdminMe>;
  /**
   * Xodimning birinchi 2FA omili: admin bergan bir martalik enrolment tokeni bilan. Tasdiqlash sessiyani
   * 2FA bilan belgilamaydi — keyin keyingi TOTP kod bilan `verifyTotp` chaqiriladi.
   */
  totpSetup(enrolmentToken?: string): Promise<TotpSetup>;
  totpConfirm(code: string, enrolmentToken?: string): Promise<{ recoveryCodes: string[] }>;
  /** Bootstrap enrolment: birinchi omil (parol) bilan step-up — POST /auth/step-up { method: 'password' }. */
  stepUpPassword(password: string): Promise<void>;
  me(): Promise<AdminMe>;
  /** O'z 2FA zaxira kodlari holati (`GET /auth/mfa/recovery-codes`; kodlarning o'zi qaytmaydi). */
  recoveryStatus(): Promise<MfaRecoveryStatus>;
  /** Yangi zaxira kodlar (`POST /auth/mfa/recovery-codes`, step-up — eski kodlar bekor bo'ladi). */
  regenerateRecoveryCodes(): Promise<string[]>;
  /** Foydalanuvchi/xodim 2FA holati va qolgan zaxira kodlar soni (`GET /admin/users/:id` → `mfa`). */
  userMfa(userId: string): Promise<AdminUserMfa>;
  /** Foydalanuvchining faol sessiyalari (`GET /admin/users/:id` → `sessions`). */
  userSessions(userId: string): Promise<AdminUserSession[]>;
  logout(): Promise<void>;
  /** Sessiyani qayta tasdiqlash: autentifikator kodi yoki bir martalik 2FA zaxira (tiklash) kodi. */
  stepUp(code: string, action: string, factor?: AdminStepUpFactor): Promise<boolean>;
  list<K extends ResourceKey>(k: K): Promise<Resources[K]>;
  update<K extends ResourceKey>(k: K, id: string, patch: Partial<Row<K>>): Promise<Row<K>>;
  create<K extends ResourceKey>(k: K, row: Row<K>): Promise<Row<K>>;
  remove<K extends ResourceKey>(k: K, id: string): Promise<void>;
  /** Domen amali (masalan, 'moderation.decide', 'users.ban'). API: POST /admin/actions/:name */
  action(name: string, payload?: Record<string, unknown>): Promise<{ ok: true }>;
  /** To'rt ko'z: so'rov yaratadi, ikkinchi admin tasdiqlagach kuchga kiradi. */
  requestApproval(
    action: FourEyesAction,
    summary: string,
    payload?: unknown,
  ): Promise<ApprovalRequest>;
  /** Tasdiqlashda `enrolment` — bir martalik xodim 2FA tokeni (faqat shu javobda keladi, saqlanmaydi). */
  decideApproval(id: string, approve: boolean): Promise<ApprovalDecision>;
  /** Moderatsiya: tinglash uchun qisqa muddatli imzolangan havola (faqat haqiqiy API; mock'da yo'q). */
  previewUrl?(moderationItemId: string): Promise<string | null>;
  /** Foydalanuvchi ko'zi bilan (faqat o'qish, audit). Faqat haqiqiy API; mock'da sahifa namunani ko'rsatadi. */
  viewAs?(userId: string, reason: string): Promise<{ data: ViewAsData; end: () => Promise<void> }>;
  settings(): Promise<PlatformSettings>;
  /** PUT /admin/settings/:key har bir kalit uchun; sezgir kalitlar 202 — boshqa admin tasdig'iga yuboriladi. */
  updateSettings(changes: SettingChange[], reason?: string): Promise<SettingsUpdateResult>;
}

let httpInstance: ReturnType<typeof createApiClient> | null = null;
/**
 * Umumiy HTTP klient (cookie + CSRF + step-up). Bo'lim-maxsus API modullari (`lib/api/*.ts`) shu orqali chaqiradi.
 */
export function adminHttp(): ReturnType<typeof createApiClient> {
  httpInstance ??= createApiClient({
    baseUrl: publicEnv.apiUrl,
    onUnauthorized: () => {
      if (typeof window !== 'undefined' && !location.pathname.startsWith('/login'))
        location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
    },
  });
  return httpInstance;
}

/** Mock rejimi (faqat dev/demo build'da `USE_MOCKS=true`). Bo'lim modullari bu holatda o'z namuna ma'lumotini qaytaradi. */
export const isMockMode = (): boolean =>
  process.env.ZORNAVO_MOCKS_COMPILED === 'true' && publicEnv.useMocks;

function realApi(): AdminApi {
  const c = adminHttp();
  const content = contentApi(c);
  return {
    // Xodim: email + parol (captcha JSON body'da `captchaToken`), so'ng majburiy 2FA (POST /auth/mfa/verify).
    // Sessiya cookie'larda; mfaToken klientda yo'q (API sessiyaga bog'laydi).
    login: async (email, password, _p, captchaToken) => {
      await c.post('/auth/email/login', {
        email,
        password,
        ...(captchaToken ? { captchaToken } : {}),
      });
      return { mfaToken: '', mfaSetupRequired: false };
    },
    verifyTotp: async (_mfaToken, code) => {
      await c.post('/auth/mfa/verify', { code });
      return c.get('/admin/me', { schema: adminMeSchema });
    },
    totpSetup: (enrolmentToken) =>
      c.post('/auth/mfa/totp/setup', enrolmentToken ? { enrolmentToken } : {}),
    totpConfirm: (code, enrolmentToken) =>
      c.post('/auth/mfa/totp/confirm', { code, ...(enrolmentToken ? { enrolmentToken } : {}) }),
    stepUpPassword: async (password) => {
      await c.post('/auth/step-up', { method: 'password', password });
    },
    me: () => c.get('/admin/me', { schema: adminMeSchema }),
    recoveryStatus: () => c.get(MFA_RECOVERY_ENDPOINTS.status, { schema: mfaRecoveryStatusSchema }),
    regenerateRecoveryCodes: async () =>
      (
        await c.post(
          MFA_RECOVERY_ENDPOINTS.regenerate,
          {},
          { schema: recoveryCodesSchema.passthrough() },
        )
      ).recoveryCodes,
    userMfa: async (userId) =>
      (
        await c.get(`/admin/users/${encodeURIComponent(userId)}`, {
          schema: z.object({ mfa: adminUserMfaSchema }).passthrough(),
        })
      ).mfa,
    userSessions: async (userId) =>
      (
        await c.get(`/admin/users/${encodeURIComponent(userId)}`, {
          schema: z
            .object({ sessions: z.array(adminUserSessionSchema.passthrough()) })
            .passthrough(),
        })
      ).sessions,
    logout: () => c.post('/auth/logout'),
    // Sessiyani qayta tasdiqlash; javob { reauthenticatedAt } — token yo'q, hech narsa saqlanmaydi.
    stepUp: async (code) => {
      try {
        await c.post('/auth/step-up', adminStepUpBody(code));
        return true;
      } catch {
        return false;
      }
    },
    list: async (k) => {
      if (k === 'approvals') {
        const rows = await c.get<Record<string, unknown>[]>('/admin/approval-requests');
        return rows.map(toApprovalRequest) as never;
      }
      if (isContentResource(k)) return content.list(k) as never;
      return c.get(`/admin/${k}`);
    },
    update: (k, id, patch) =>
      isContentResource(k)
        ? (content.update(k, id, patch as Record<string, unknown>) as never)
        : c.patch(`/admin/${k}/${encodeURIComponent(id)}`, patch),
    create: (k, row) =>
      isContentResource(k)
        ? (content.create(k, row as Record<string, unknown>) as never)
        : c.post(`/admin/${k}`, row),
    remove: (k, id) =>
      isContentResource(k)
        ? (content.remove(k, id) as never)
        : c.delete(`/admin/${k}/${encodeURIComponent(id)}`),
    action: async (name, payload) =>
      (await content.action(name, payload ?? {})) ??
      c.post(`/admin/actions/${name}`, payload ?? {}),
    // To'rt ko'z: POST /admin/approval-requests (202); ikkinchi admin tasdiqlagach API amalni bajaradi.
    requestApproval: async (action, summary, payload) => {
      const body = {
        ...((content.approvalPayload(action, payload) as Record<string, unknown> | undefined) ??
          {}),
        reason: summary,
      };
      return toApprovalRequest(
        await c.post<Record<string, unknown>>('/admin/approval-requests', {
          action,
          payload: body,
          reason: summary,
        }),
      );
    },
    previewUrl: (id) => content.previewUrl(id),
    viewAs: (id, reason) => content.viewAs(id, reason),
    decideApproval: async (id, approve) => {
      const raw = await c.post<Record<string, unknown>>(
        `/admin/approval-requests/${encodeURIComponent(id)}/${approve ? 'approve' : 'reject'}`,
        {},
      );
      const enrolment = approvalEnrolment(raw);
      return { ...toApprovalRequest(raw), ...(enrolment ? { enrolment } : {}) };
    },
    settings: async () => fromApiSettings(await c.get<Record<string, unknown>>('/admin/settings')),
    updateSettings: async (changes, reason) => {
      const result: SettingsUpdateResult = { applied: [], pending: [], pendingKeys: [] };
      for (const ch of changes) {
        const r = await c.put<{
          key: string;
          approvalRequired?: boolean;
          approvalRequest?: Record<string, unknown>;
        }>(`/admin/settings/${encodeURIComponent(ch.key)}`, {
          value: ch.value,
          ...(reason ? { reason } : {}),
        });
        if (r.approvalRequired && r.approvalRequest) {
          result.pending.push(toApprovalRequest(r.approvalRequest));
          result.pendingKeys.push(ch.key);
        } else result.applied.push(ch.key);
      }
      return result;
    },
  };
}

let instance: AdminApi | null = null;
export function getApi(): AdminApi {
  if (!instance) {
    // `process.env.ZORNAVO_MOCKS_COMPILED` build vaqtida "true"/"false" bilan almashtiriladi (next.config.ts):
    // production build'da shart doim false — mock modul (soxta TOTP, persona sessiyasi) bundle'ga kirmaydi.
    if (process.env.ZORNAVO_MOCKS_COMPILED === 'true' && publicEnv.useMocks) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      instance = (require('./mock-api') as typeof import('./mock-api')).mockApi();
    } else {
      instance = realApi();
    }
  }
  return instance;
}
export type { ViewAsData } from './content-api';
export type { OneTimeEnrolment } from './settings-map';
export { DEMO_LOGIN, MOCK_TOTP, PERSONAS, type Persona } from './mock-constants';
