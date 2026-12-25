/**
 * Tinglovchi shikoyatlari (admin): `GET /admin/trust/reports`, `POST /admin/trust/reports/:id/decision` (`moderation.review`).
 * Mock rejimda xotiradagi namuna ro'yxat (mock moduli import qilinmaydi).
 */
import type { AdminReport } from '@zornavo/shared';
import { adminHttp, isMockMode } from '../api';

export type ReportStatusFilter = 'active' | 'open' | 'in_review' | 'resolved' | 'dismissed';
export type ReportDecision = 'remove_content' | 'resolve' | 'dismiss';
export interface ReportsQuery {
  status: ReportStatusFilter;
  targetType?: string;
}

const iso = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const id = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, '0')}`;
const target = (
  title: string,
  subtitle: string | null,
  excerpt: string | null = null,
  visible = true,
) => ({ title, subtitle, visible, excerpt, ownerUserId: null });

/** Mock ma'lumotlar (o'zbekcha namuna matnlar). */
export function seedReports(): AdminReport[] {
  const base = { handledAt: null, resolutionNote: null, comment: null, status: 'open' as const };
  return [
    {
      ...base,
      id: id(1),
      targetType: 'playlist',
      targetId: id(101),
      reason: 'spam',
      details: 'Tavsifda reklama havolalari bor',
      reporter: 'Dilnoza',
      createdAt: iso(2),
      openCount: 3,
      target: target(
        'TOP 2026 — BEPUL YUKLAB OLISH',
        'promo_uz',
        "Barcha qo'shiqlarni bepul yuklab oling: bit.ly/...",
      ),
    },
    {
      ...base,
      id: id(2),
      targetType: 'track',
      targetId: id(102),
      reason: 'copyright',
      details: "Bu mening qo'shig'im, ruxsatsiz yuklangan",
      reporter: 'Jasur',
      createdAt: iso(5),
      openCount: 1,
      target: target('Yomg‘ir', 'Noma’lum ijrochi'),
    },
    {
      ...base,
      id: id(3),
      targetType: 'comment',
      targetId: id(103),
      reason: 'abuse',
      details: null,
      reporter: 'Madina',
      createdAt: iso(9),
      openCount: 2,
      target: target('Anvar', 'Toshkent oqshomi', 'Haqoratli izoh matni (namuna)'),
      comment: {
        body: 'Haqoratli izoh matni (namuna)',
        status: 'published',
        authorId: id(201),
        author: 'Anvar',
      },
    },
    {
      ...base,
      id: id(4),
      targetType: 'artist',
      targetId: id(104),
      reason: 'impersonation',
      details: 'Rasmiy sahifa emas, soxta profil',
      reporter: 'Sardor',
      createdAt: iso(20),
      openCount: 1,
      target: target('Shahzoda (rasmiy)', null),
    },
    {
      ...base,
      id: id(5),
      targetType: 'album',
      targetId: id(105),
      reason: 'wrong_metadata',
      details: 'Yili 2019 emas, 2021',
      reporter: 'Kamola',
      createdAt: iso(30),
      openCount: 1,
      target: target('Bahor', 'Ozodbek'),
    },
    {
      ...base,
      id: id(6),
      targetType: 'track',
      targetId: id(106),
      reason: 'explicit_unmarked',
      details: null,
      reporter: 'Bekzod',
      createdAt: iso(80),
      openCount: 0,
      status: 'resolved',
      handledAt: iso(70),
      resolutionNote: 'Trekka 18+ belgisi qo‘yildi',
      target: target('Kecha', 'MC Uz'),
    },
  ];
}

let mockRows: AdminReport[] | null = null;
const mockList = () => (mockRows ??= seedReports());

export const reportsApi = {
  list: async (q: ReportsQuery): Promise<AdminReport[]> => {
    if (isMockMode()) {
      await new Promise((r) => setTimeout(r, 200));
      return mockList().filter(
        (r) =>
          (q.status === 'active'
            ? r.status === 'open' || r.status === 'in_review'
            : r.status === q.status) &&
          (!q.targetType || r.targetType === q.targetType),
      );
    }
    return adminHttp().get<AdminReport[]>('/admin/trust/reports', {
      query: {
        status: q.status === 'active' ? undefined : q.status,
        targetType: q.targetType,
        limit: 100,
      },
    });
  },
  decide: async (
    reportId: string,
    decision: ReportDecision,
    note?: string,
  ): Promise<{ id: string; status: string }> => {
    if (isMockMode()) {
      const rows = mockList();
      const r = rows.find((x) => x.id === reportId);
      if (!r) throw new Error('not found');
      const status = decision === 'dismiss' ? 'dismissed' : 'resolved';
      for (const x of rows) {
        if (
          x.id === reportId ||
          (decision !== 'dismiss' &&
            x.targetType === r.targetType &&
            x.targetId === r.targetId &&
            (x.status === 'open' || x.status === 'in_review'))
        ) {
          Object.assign(x, {
            status,
            handledAt: new Date().toISOString(),
            resolutionNote: note ?? null,
          });
          if (decision === 'remove_content' && x.target) x.target = { ...x.target, visible: false };
        }
      }
      return { id: reportId, status };
    }
    return adminHttp().post('/admin/trust/reports/' + encodeURIComponent(reportId) + '/decision', {
      decision,
      note: note?.trim() || undefined,
    });
  },
};
