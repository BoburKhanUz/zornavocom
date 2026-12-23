/**
 * Admin mock qatlami (API'siz namuna ma'lumotlar, xotirada audit). FAQAT dev yoki
 * ALLOW_MOCKS_IN_PROD=true bilan yig'ilgan demo build'larda bundle'ga kiradi: `getApi()` uni build
 * vaqtidagi `process.env.ZORNAVO_MOCKS_COMPILED` sharti ostida yuklaydi.
 */
import type { ApprovalRequest, PlatformSettings } from '@zornavo/shared';
import { MOCK_SESSION_COOKIE, mockDelay, mockError, readCookie } from '@zornavo/panel-ui';
import * as M from './mock-data';
import { rowId, type AdminApi, type ResourceKey, type Resources, type Row } from './api';

export const resources = {
  users: M.users, moderation: M.moderationQueue, catalogArtists: M.catalogArtists, albums: M.catalogAlbums, tracks: M.catalogTracks, genres: M.genres,
  history: M.editHistory, duplicates: M.duplicates, homeSections: M.homeSections, banners: M.banners, playlists: M.playlists, premieres: M.premieres,
  pages: M.pages, translations: M.translations, applications: M.applications, claims: M.claims, labels: M.labels, contractTemplates: M.contractTemplates,
  signatures: M.signatures, plans: M.plans, promoCodes: M.promoCodes, transactions: M.transactions, royalties: M.royalties, payees: M.topPayees, ads: M.ads,
  pushCampaigns: M.pushCampaigns, services: M.services, queues: M.queues, failedJobs: M.failedJobs, sms: M.smsStats, flags: M.flags, tickets: M.tickets,
  privacy: M.privacyRequests, fraud: M.fraudFlags, takedowns: M.takedowns, roles: M.roles, admins: M.adminAccounts, logins: M.logins, approvals: M.approvals,
  ipAllowlist: M.ipAllowlist, audit: M.auditLog,
};
export function currentPersona(): M.Persona | null {
  const v = readCookie(MOCK_SESSION_COOKIE);
  return v && (M.PERSONAS as string[]).includes(v) ? (v as M.Persona) : null;
}
function setMockSession(p: M.Persona | null) {
  document.cookie = p ? `${MOCK_SESSION_COOKIE}=${p}; path=/; max-age=43200; samesite=strict` : `${MOCK_SESSION_COOKIE}=; path=/; max-age=0`;
}

export function mockApi(): AdminApi {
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
      // Xodim 2FA amallari tasdiqlansa — bir martalik enrolment tokeni (haqiqiy API kabi faqat shu javobda).
      const enrolment = approve && (req.action === 'admins.create' || req.action === 'staff.mfa_reset')
        ? { token: `zv-enrol-${Math.random().toString(36).slice(2, 8)}-MOCK-${Math.random().toString(36).slice(2, 8)}`, expiresAt: new Date(Date.now() + 86_400_000).toISOString() }
        : undefined;
      return mockDelay({ ...db.approvals[i]!, ...(enrolment ? { enrolment } : {}) });
    },
    settings: async () => mockDelay(structuredClone(settings)),
    updateSettings: async (changes) => {
      const req: ApprovalRequest = { id: `apr_${Date.now()}`, action: 'settings.update', summary: changes.map((c) => c.key).join(', '), requestedBy: me().id, requestedAt: new Date().toISOString(), status: 'pending', decidedBy: null };
      db.approvals.unshift(req);
      audit('approval.request', 'settings.update', { summary: req.summary });
      return mockDelay({ applied: [], pending: [req] }, 400);
    },
    totpSetup: async () => mockDelay({ secret: 'MOCKSECRETMOCKSECRET', otpauthUrl: 'otpauth://totp/Zornavo:mock?secret=MOCKSECRETMOCKSECRET&issuer=Zornavo' }, 300),
    stepUpPassword: async () => mockDelay(undefined, 200),
    totpConfirm: async (code) => (code === M.MOCK_TOTP ? mockDelay({ recoveryCodes: ['mock-0001', 'mock-0002'] }, 300) : mockError(400, 'TOTP_INVALID', 'Invalid code')),
  };
}

