/**
 * Admin mock qatlami (API'siz namuna ma'lumotlar, xotirada audit). FAQAT dev yoki
 * ALLOW_MOCKS_IN_PROD=true bilan yig'ilgan demo build'larda bundle'ga kiradi: `getApi()` uni build
 * vaqtidagi `process.env.ZORNAVO_MOCKS_COMPILED` sharti ostida yuklaydi.
 */
import { isFourEyesSettingKey, type ApprovalRequest, type PlatformSettings } from '@zornavo/shared';
import { MOCK_SESSION_COOKIE, mockDelay, mockError, readCookie } from '@zornavo/panel-ui';
import type { HomeSectionRow } from './edit-forms';
import * as M from './mock-data';
import {
  applyApiSettingChanges,
  type SettingChange,
  type SettingsUpdateResult,
} from './settings-map';

/** Namuna zaxira kodlar (API formati `abcd-efgh`, 10 ta). */
function mockRecoveryCodes(): string[] {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const pick = () => abc[Math.floor(Math.random() * abc.length)]!;
  return Array.from(
    { length: 10 },
    () => `${Array.from({ length: 4 }, pick).join('')}-${Array.from({ length: 4 }, pick).join('')}`,
  );
}
/**
 * Amaldagi bir martalik zaxira kodlar (API: hash'lari saqlanadi, ishlatilgani o'chadi). Boshlang'ich 2 ta namuna kod
 * — "qolgan: 2" holatini ko'rsatish va mock rejimida tiklash kodi bilan step-up'ni sinash uchun.
 */
let recoveryCodes = new Set<string>(['zv2a-demo', 'zv3b-demo']);
let recovery = {
  remaining: recoveryCodes.size,
  total: 10,
  generatedAt: '2026-10-14T08:12:00.000Z' as string | null,
};
/** Zaxira kodni bir marta ishlatadi (login 2FA va step-up uchun umumiy). */
function consumeRecoveryCode(code: string): boolean {
  if (!recoveryCodes.delete(code.trim().toLowerCase())) return false;
  recovery = { ...recovery, remaining: recoveryCodes.size };
  return true;
}
import { rowId, type AdminApi, type ResourceKey, type Resources, type Row } from './api';

export const resources = {
  users: M.users,
  moderation: M.moderationQueue,
  catalogArtists: M.catalogArtists,
  albums: M.catalogAlbums,
  tracks: M.catalogTracks,
  genres: M.genres,
  history: M.editHistory,
  duplicates: M.duplicates,
  homeSections: M.homeSections,
  banners: M.banners,
  playlists: M.playlists,
  premieres: M.premieres,
  pages: M.pages,
  translations: M.translations,
  applications: M.applications,
  claims: M.claims,
  labels: M.labels,
  contractTemplates: M.contractTemplates,
  signatures: M.signatures,
  plans: M.plans,
  promoCodes: M.promoCodes,
  transactions: M.transactions,
  royalties: M.royalties,
  payees: M.topPayees,
  ads: M.ads,
  pushCampaigns: M.pushCampaigns,
  services: M.services,
  queues: M.queues,
  failedJobs: M.failedJobs,
  sms: M.smsStats,
  flags: M.flags,
  tickets: M.tickets,
  privacy: M.privacyRequests,
  fraud: M.fraudFlags,
  takedowns: M.takedowns,
  roles: M.roles,
  admins: M.adminAccounts,
  logins: M.logins,
  approvals: M.approvals,
  ipAllowlist: M.ipAllowlist,
  audit: M.auditLog,
};
export function currentPersona(): M.Persona | null {
  const v = readCookie(MOCK_SESSION_COOKIE);
  return v && (M.PERSONAS as string[]).includes(v) ? (v as M.Persona) : null;
}
function setMockSession(p: M.Persona | null) {
  document.cookie = p
    ? `${MOCK_SESSION_COOKIE}=${p}; path=/; max-age=43200; samesite=strict`
    : `${MOCK_SESSION_COOKIE}=; path=/; max-age=0`;
}

export function mockApi(): AdminApi {
  const db = structuredClone(resources) as Resources;
  let settings = structuredClone(M.initialSettings);
  /** Tasdiq kutayotgan sozlama o'zgarishlari (so'rov id → kalitlar), tasdiqlansa qo'llanadi. */
  const pendingSettings = new Map<string, SettingChange[]>();
  let pendingPersona: M.Persona = 'super_admin';
  // 2FA ixtiyoriy: namuna rejimda yoqilgan holda boshlanadi.
  const MFA_OFF = 'zv-mock-mfa-off';
  const store = typeof window === 'undefined' ? null : window.sessionStorage;
  let mfaOn = store?.getItem(MFA_OFF) !== '1';
  const setMfa = (on: boolean) => {
    mfaOn = on;
    store?.setItem(MFA_OFF, on ? '0' : '1');
  };
  const me = () => ({ ...M.mockMe(currentPersona() ?? 'moderator'), totpEnabled: mfaOn });
  const audit = (action: string, target: string, details: unknown = {}) => {
    db.audit.unshift({
      id: `aud_${Date.now()}`,
      at: new Date().toISOString(),
      actor: me().email,
      action,
      target,
      ip: '127.0.0.1',
      details: JSON.stringify(details),
    });
  };
  const find = <K extends ResourceKey>(k: K, id: string) =>
    (db[k] as Row<K>[]).findIndex((r) => rowId(k, r) === id);
  return {
    login: async (email, password, persona) => {
      if (!email.includes('@') || password.length < 4)
        return mockError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
      pendingPersona = persona ?? 'super_admin';
      if (!mfaOn) setMockSession(pendingPersona);
      return mockDelay({ mfaRequired: mfaOn }, 500);
    },
    verifyTotp: async (code) => {
      // Namuna: zaxira kod (`abcd-efgh`) ham qabul qilinadi — qolgan soni kamayadi (API: bir martalik, audit + email).
      if (code !== M.MOCK_TOTP && !consumeRecoveryCode(code))
        return mockError(400, 'MFA_INVALID_CODE', 'Invalid code');
      setMockSession(pendingPersona);
      return mockDelay(M.mockMe(pendingPersona), 400);
    },
    me: async () =>
      currentPersona() ? mockDelay(me(), 150) : mockError(401, 'UNAUTHORIZED', 'Not signed in'),
    logout: async () => {
      setMockSession(null);
      return mockDelay(undefined, 100);
    },
    stepUp: async (code, _action, factor = 'totp') => {
      if (factor === 'password') return mockDelay(code.length > 0, 400);
      if (factor !== 'recovery') return mockDelay(/^\d{6}$/.test(code), 400);
      // Zaxira kod: bir martalik (API kabi) — ishlatilgani qayta qabul qilinmaydi.
      const ok = consumeRecoveryCode(code);
      if (ok) audit('auth.step_up.recovery', me().id, { remaining: recovery.remaining });
      return mockDelay(ok, 400);
    },
    list: async (k) => mockDelay(structuredClone(db[k])),
    update: async (k, id, patch) => {
      const i = find(k, id);
      if (i < 0) return mockError(404, 'NOT_FOUND', 'Not found');
      const arr = db[k] as Row<typeof k>[];
      arr[i] = { ...arr[i]!, ...patch };
      audit(`${k}.update`, id, patch);
      return mockDelay(structuredClone(arr[i]!));
    },
    create: async (k, row) => {
      (db[k] as Row<typeof k>[]).unshift(row);
      audit(`${k}.create`, rowId(k, row));
      return mockDelay(row);
    },
    remove: async (k, id) => {
      const i = find(k, id);
      if (i >= 0) (db[k] as unknown[]).splice(i, 1);
      audit(`${k}.delete`, id);
      return mockDelay(undefined);
    },
    action: async (name, payload) => {
      if (name === 'moderation.decide') {
        const ids = (payload?.itemIds as string[]) ?? [];
        db.moderation = db.moderation.filter((m) => !ids.includes(m.id));
      }
      if (name === 'home.publish') {
        const order = (payload?.order as string[]) ?? [];
        db.homeSections = (db.homeSections as HomeSectionRow[]).map((h) =>
          order.includes(h.id)
            ? {
                ...h,
                order: { ...h.order, [String(payload?.target)]: order.indexOf(h.id) },
              }
            : h,
        );
      }
      if (name === 'settings.allFree') settings = { ...settings, allFree: !!payload?.value };
      audit(name, String(payload?.target ?? payload?.itemIds ?? '—'), payload);
      return mockDelay({ ok: true as const }, 350);
    },
    requestApproval: async (action, summary, payload) => {
      const req: ApprovalRequest = {
        id: `apr_${Date.now()}`,
        action,
        summary,
        requestedBy: me().id,
        requestedAt: new Date().toISOString(),
        status: 'pending',
        decidedBy: null,
      };
      db.approvals.unshift(req);
      if (action === 'settings.update' && payload)
        settings = { ...settings, ...(payload as Partial<PlatformSettings>) };
      audit('approval.request', action, { summary });
      return mockDelay(req, 400);
    },
    decideApproval: async (id, approve) => {
      const i = find('approvals', id);
      const req = db.approvals[i];
      if (!req) return mockError(404, 'NOT_FOUND', 'Not found');
      if (req.requestedBy === me().id)
        return mockError(403, 'FOUR_EYES', 'Cannot approve own request');
      db.approvals[i] = { ...req, status: approve ? 'approved' : 'rejected', decidedBy: me().id };
      audit(approve ? 'approval.approve' : 'approval.reject', id);
      const changes = pendingSettings.get(id);
      pendingSettings.delete(id);
      if (approve && changes) settings = applyApiSettingChanges(settings, changes);
      // Xodim 2FA amallari tasdiqlansa — bir martalik enrolment tokeni (haqiqiy API kabi faqat shu javobda).
      const enrolment =
        approve && (req.action === 'admins.create' || req.action === 'staff.mfa_reset')
          ? {
              token: `zv-enrol-${Math.random().toString(36).slice(2, 8)}-MOCK-${Math.random().toString(36).slice(2, 8)}`,
              expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            }
          : undefined;
      return mockDelay({ ...db.approvals[i]!, ...(enrolment ? { enrolment } : {}) });
    },
    settings: async () => mockDelay(structuredClone(settings)),
    // API bilan bir xil: oddiy kalitlar darhol qo'llanadi (200), to'rt ko'z kalitlari (`FOUR_EYES_SETTING_KEYS`)
    // har biri alohida `settings.update` tasdiq so'rovi (202) — boshqa admin tasdiqlagach qo'llanadi.
    updateSettings: async (changes) => {
      const result: SettingsUpdateResult = { applied: [], pending: [], pendingKeys: [] };
      const immediate = changes.filter((c) => !isFourEyesSettingKey(c.key));
      settings = applyApiSettingChanges(settings, immediate);
      for (const c of immediate) {
        result.applied.push(c.key);
        audit('settings.update', c.key, { value: c.value });
      }
      for (const c of changes.filter((x) => isFourEyesSettingKey(x.key))) {
        const req: ApprovalRequest = {
          id: `apr_${Date.now()}_${result.pending.length}`,
          action: 'settings.update',
          summary: c.key,
          requestedBy: me().id,
          requestedAt: new Date().toISOString(),
          status: 'pending',
          decidedBy: null,
        };
        db.approvals.unshift(req);
        pendingSettings.set(req.id, [c]);
        audit('approval.request', 'settings.update', { summary: req.summary });
        result.pending.push(req);
        result.pendingKeys.push(c.key);
      }
      return mockDelay(result, 400);
    },
    totpSetup: async () =>
      mockDelay(
        {
          secret: 'MOCKSECRETMOCKSECRET',
          otpauthUrl:
            'otpauth://totp/Zo%CA%BBrNavo:mock?secret=MOCKSECRETMOCKSECRET&issuer=Zo%CA%BBrNavo',
        },
        300,
      ),
    totpConfirm: async (code) => {
      if (code !== M.MOCK_TOTP) return mockError(400, 'MFA_INVALID_CODE', 'Invalid code');
      setMfa(true);
      return mockDelay({ recoveryCodes: mockRecoveryCodes() }, 300);
    },
    totpDisable: async () => {
      setMfa(false);
      return mockDelay(undefined, 200);
    },
    recoveryStatus: async () =>
      mockDelay(
        {
          mfaEnabled: true,
          remaining: recovery.remaining,
          total: recovery.total,
          generatedAt: recovery.generatedAt,
          lowThreshold: 3,
        },
        200,
      ),
    regenerateRecoveryCodes: async () => {
      const codes = mockRecoveryCodes();
      recoveryCodes = new Set(codes);
      recovery = {
        remaining: codes.length,
        total: codes.length,
        generatedAt: new Date().toISOString(),
      };
      audit('auth.mfa.recovery_codes', me().id, { count: codes.length });
      return mockDelay(codes, 300);
    },
    userSessions: async () =>
      mockDelay(
        [
          {
            id: 'ses_1',
            platform: 'android',
            deviceName: 'Android 14 · ZoʻrNavo 1.0.3',
            city: 'Toshkent',
            countryCode: 'UZ',
            lastUsedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
          },
          {
            id: 'ses_2',
            platform: 'web',
            deviceName: 'Chrome · Windows',
            city: 'Samarqand',
            countryCode: 'UZ',
            lastUsedAt: new Date(Date.now() - 2900 * 60_000).toISOString(),
          },
        ],
        200,
      ),
    // Namuna: har bir foydalanuvchi uchun barqaror (id'dan) qiymat; tinglovchilarning bir qismida 2FA yo'q.
    userMfa: async (userId) => {
      const n = [...userId].reduce((a, ch) => a + ch.charCodeAt(0), 0);
      return mockDelay(
        n % 3 === 0
          ? { enabled: false, recoveryCodesRemaining: null, recoveryCodesGeneratedAt: null }
          : {
              enabled: true,
              recoveryCodesRemaining: n % 11,
              recoveryCodesGeneratedAt: '2026-11-02T09:30:00.000Z',
            },
        200,
      );
    },
  };
}
