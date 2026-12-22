/**
 * Admin API klienti. Haqiqiy rejimda barcha so'rovlar httpOnly cookie (credentials: 'include') va
 * X-CSRF-Token bilan yuboriladi; muhim amallar X-Step-Up-Token talab qiladi. Ruxsatlar API'da tekshiriladi.
 * Mock rejimda (standart) ma'lumotlar xotirada saqlanadi va har bir o'zgarish audit jurnaliga yoziladi.
 */
import { adminMeSchema, type AdminMe, type ApprovalRequest, type FourEyesAction, type PlatformSettings } from '@zornavo/shared';
import { MOCK_SESSION_COOKIE, createApiClient, mockDelay, mockError, publicEnv, readCookie } from '@zornavo/panel-ui';
import * as M from './mock-data';

export const resources = {
  users: M.users, moderation: M.moderationQueue, catalogArtists: M.catalogArtists, albums: M.catalogAlbums, tracks: M.catalogTracks, genres: M.genres,
  history: M.editHistory, duplicates: M.duplicates, homeSections: M.homeSections, banners: M.banners, playlists: M.playlists, premieres: M.premieres,
  pages: M.pages, translations: M.translations, applications: M.applications, claims: M.claims, labels: M.labels, contractTemplates: M.contractTemplates,
  signatures: M.signatures, plans: M.plans, promoCodes: M.promoCodes, transactions: M.transactions, royalties: M.royalties, payees: M.topPayees, ads: M.ads,
  pushCampaigns: M.pushCampaigns, services: M.services, queues: M.queues, failedJobs: M.failedJobs, sms: M.smsStats, flags: M.flags, tickets: M.tickets,
  privacy: M.privacyRequests, fraud: M.fraudFlags, takedowns: M.takedowns, roles: M.roles, admins: M.adminAccounts, logins: M.logins, approvals: M.approvals,
  ipAllowlist: M.ipAllowlist, audit: M.auditLog,
};
export type Resources = { [K in keyof typeof resources]: (typeof resources)[K] };
export type ResourceKey = keyof Resources;
export type Row<K extends ResourceKey> = Resources[K][number];

const ID_KEYS: Partial<Record<ResourceKey, string>> = { plans: 'code', promoCodes: 'code', flags: 'key', translations: 'key', ipAllowlist: 'cidr', services: 'name', queues: 'name', sms: 'provider', payees: 'name' };
export const rowId = <K extends ResourceKey>(k: K, row: Row<K>): string => String((row as Record<string, unknown>)[ID_KEYS[k] ?? 'id']);

export interface AdminApi {
  login(email: string, password: string, persona?: M.Persona, turnstileToken?: string): Promise<{ mfaToken: string; mfaSetupRequired: boolean }>;
  verifyTotp(mfaToken: string, code: string): Promise<AdminMe>;
  me(): Promise<AdminMe>;
  logout(): Promise<void>;
  stepUp(code: string, action: string): Promise<boolean>;
  list<K extends ResourceKey>(k: K): Promise<Resources[K]>;
  update<K extends ResourceKey>(k: K, id: string, patch: Partial<Row<K>>): Promise<Row<K>>;
  create<K extends ResourceKey>(k: K, row: Row<K>): Promise<Row<K>>;
  remove<K extends ResourceKey>(k: K, id: string): Promise<void>;
  /** Domen amali (masalan, 'moderation.decide', 'users.ban'). API: POST /admin/actions/:name */
  action(name: string, payload?: Record<string, unknown>): Promise<{ ok: true }>;
  /** To'rt ko'z: so'rov yaratadi, ikkinchi admin tasdiqlagach kuchga kiradi. */
  requestApproval(action: FourEyesAction, summary: string, payload?: unknown): Promise<ApprovalRequest>;
  decideApproval(id: string, approve: boolean): Promise<ApprovalRequest>;
  settings(): Promise<PlatformSettings>;
}

function realApi(): AdminApi {
  let stepUpToken: string | null = null;
  const c = createApiClient({
    baseUrl: publicEnv.apiUrl,
    onUnauthorized: () => {
      if (typeof window !== 'undefined' && !location.pathname.startsWith('/login')) location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
    },
    getStepUpToken: () => stepUpToken,
  });
  return {
    login: (email, password, _p, turnstileToken) => c.post('/admin/auth/login', { email, password, turnstileToken }),
    verifyTotp: (mfaToken, code) => c.post('/admin/auth/totp', { mfaToken, code }, { schema: adminMeSchema }),
    me: () => c.get('/admin/me', { schema: adminMeSchema }),
    logout: () => c.post('/auth/logout'),
    stepUp: async (code, action) => {
      try {
        const r = await c.post<{ stepUpToken: string }>('/auth/step-up', { code, action, method: 'totp' });
        stepUpToken = r.stepUpToken;
        return true;
      } catch {
        return false;
      }
    },
    list: (k) => c.get(`/admin/${k}`),
    update: (k, id, patch) => c.patch(`/admin/${k}/${encodeURIComponent(id)}`, patch, { stepUp: true }),
    create: (k, row) => c.post(`/admin/${k}`, row, { stepUp: true }),
    remove: (k, id) => c.delete(`/admin/${k}/${encodeURIComponent(id)}`, { stepUp: true }),
    action: (name, payload) => c.post(`/admin/actions/${name}`, payload ?? {}, { stepUp: true }),
    requestApproval: (action, summary, payload) => c.post('/admin/approvals', { action, summary, payload }, { stepUp: true }),
    decideApproval: (id, approve) => c.post(`/admin/approvals/${id}/${approve ? 'approve' : 'reject'}`, undefined, { stepUp: true }),
    settings: () => c.get('/admin/settings'),
  };
}

export function currentPersona(): M.Persona | null {
  const v = readCookie(MOCK_SESSION_COOKIE);
  return v && (M.PERSONAS as string[]).includes(v) ? (v as M.Persona) : null;
}
function setMockSession(p: M.Persona | null) {
  document.cookie = p ? `${MOCK_SESSION_COOKIE}=${p}; path=/; max-age=43200; samesite=strict` : `${MOCK_SESSION_COOKIE}=; path=/; max-age=0`;
}

function mockApi(): AdminApi {
  const db = structuredClone(resources) as Resources;
  let settings = structuredClone(M.initialSettings);
  let pendingPersona: M.Persona = 'super_admin';
  const me = () => M.mockMe(currentPersona() ?? 'moderator');
  const audit = (action: string, target: string, details: unknown = {}) => {
    db.audit.unshift({ id: `aud_${Date.now()}`, at: new Date().toISOString(), actor: me().email, action, target, ip: '127.0.0.1', details: JSON.stringify(details) });
  };
  const find = <K extends ResourceKey>(k: K, id: string) => (db[k] as Row<K>[]).findIndex((r) => rowId(k, r) === id);
  return {
    login: async (email, password, persona) => {
      if (!email.includes('@') || password.length < 4) return mockError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
      pendingPersona = persona ?? 'super_admin';
      return mockDelay({ mfaToken: 'mock-mfa', mfaSetupRequired: false }, 500);
    },
    verifyTotp: async (_t, code) => {
      if (code !== M.MOCK_TOTP) return mockError(400, 'TOTP_INVALID', 'Invalid code');
      setMockSession(pendingPersona);
      return mockDelay(M.mockMe(pendingPersona), 400);
    },
    me: async () => (currentPersona() ? mockDelay(me(), 150) : mockError(401, 'UNAUTHORIZED', 'Not signed in')),
    logout: async () => {
      setMockSession(null);
      return mockDelay(undefined, 100);
    },
    stepUp: async (code) => mockDelay(/^\d{6}$/.test(code), 400),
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
      if (name === 'settings.allFree') settings = { ...settings, allFree: !!payload?.value };
      audit(name, String(payload?.target ?? payload?.itemIds ?? '—'), payload);
      return mockDelay({ ok: true as const }, 350);
    },
    requestApproval: async (action, summary, payload) => {
      const req: ApprovalRequest = { id: `apr_${Date.now()}`, action, summary, requestedBy: me().id, requestedAt: new Date().toISOString(), status: 'pending', decidedBy: null };
      db.approvals.unshift(req);
      if (action === 'settings.update' && payload) settings = { ...settings, ...(payload as Partial<PlatformSettings>) };
      audit('approval.request', action, { summary });
      return mockDelay(req, 400);
    },
    decideApproval: async (id, approve) => {
      const i = find('approvals', id);
      const req = db.approvals[i];
      if (!req) return mockError(404, 'NOT_FOUND', 'Not found');
      if (req.requestedBy === me().id) return mockError(403, 'FOUR_EYES', 'Cannot approve own request');
      db.approvals[i] = { ...req, status: approve ? 'approved' : 'rejected', decidedBy: me().id };
      audit(approve ? 'approval.approve' : 'approval.reject', id);
      return mockDelay(db.approvals[i]!);
    },
    settings: async () => mockDelay(structuredClone(settings)),
  };
}

let instance: AdminApi | null = null;
export function getApi(): AdminApi {
  instance ??= publicEnv.useMocks ? mockApi() : realApi();
  return instance;
}
export { MOCK_TOTP, PERSONAS, type Persona } from './mock-data';
