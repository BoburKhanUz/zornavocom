import { defaultJobId, JOB_QUEUE, jobPayloadSchemas, JOBS, QUEUES } from '@zornavo/shared';
import { runLegalChangeNotify, type LegalChangeDeps } from './legal-change';
import { renderText } from './templates';

/* eslint-disable @typescript-eslint/no-explicit-any */
const VERSION_ID = '0190a1b2-0000-7000-8000-000000000001';
const uid = (n: number) => `0190a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;

function deps(opts: {
  status?: string;
  audience?: string;
  users: { id: string; locale: string }[];
  chunk?: number;
}) {
  const notify = jest.fn(async (userId: string, _input: any) => ({ id: `n-${userId}` }));
  const add = jest.fn(async () => 'job');
  const findMany = jest.fn(async (args: any) => {
    const after = args.where.id?.gt;
    return opts.users.filter((u) => !after || u.id > after).slice(0, args.take);
  });
  const d = {
    prisma: {
      contractVersion: {
        findUnique: jest.fn(async () => ({
          id: VERSION_ID,
          version: 2,
          status: opts.status ?? 'published',
          effectiveAt: new Date('2027-01-25T00:00:00Z'),
          publishedAt: new Date('2026-12-22T00:00:00Z'),
          template: {
            code: 'terms_of_use',
            audience: opts.audience ?? 'listener',
            isActive: true,
            titleI18n: { 'uz-Latn': 'Foydalanish shartlari', ru: 'Пользовательское соглашение' },
          },
        })),
      },
      user: { findMany },
    },
    settings: { get: jest.fn(async () => opts.chunk ?? 1000) },
    notifications: { notify },
    queues: { add },
  } as unknown as LegalChangeDeps;
  return { d, notify, add, findMany };
}
const ctx = { log: { info: jest.fn() } } as any;

describe('legal-change-notify', () => {
  it('kontraktda: notifications navbati, sxema, deterministik jobId (":" siz)', () => {
    expect(JOB_QUEUE[JOBS.legalChangeNotify]).toBe(QUEUES.notifications);
    const parsed = jobPayloadSchemas[JOBS.legalChangeNotify].parse({ versionId: VERSION_ID });
    expect(parsed.afterUserId).toBeNull();
    expect(defaultJobId(JOBS.legalChangeNotify, parsed)).toBe(`legal-notify-${VERSION_ID}-start`);
    expect(
      defaultJobId(JOBS.legalChangeNotify, { versionId: VERSION_ID, afterUserId: uid(5) }),
    ).not.toContain(':');
    expect(jobPayloadSchemas[JOBS.legalChangeNotify].safeParse({ versionId: 'x' }).success).toBe(
      false,
    );
  });

  it("har bir faol foydalanuvchiga system bildirishnoma (tilida, dedupeKey, havola) — bo'laklab, keyingi bo'lak navbatga", async () => {
    const users = [uid(1), uid(2), uid(3)].map((id, i) => ({
      id,
      locale: i === 1 ? 'ru' : 'uz-Latn',
    }));
    const { d, notify, add, findMany } = deps({ users, chunk: 2 });
    const r1 = await runLegalChangeNotify(d, { versionId: VERSION_ID, afterUserId: null }, ctx);
    expect(r1).toEqual({ users: 2, notified: 2, next: true });
    expect(findMany.mock.calls[0][0].where).toMatchObject({ deletedAt: null, status: 'active' });
    expect(notify).toHaveBeenCalledWith(
      uid(2),
      expect.objectContaining({
        type: 'system',
        titleKey: 'notifications.legal_update',
        dedupeKey: `legal:${VERSION_ID}:${uid(2)}`,
        channels: ['email'],
        params: { document: 'Пользовательское соглашение', date: '2027-01-25', version: 2 },
        data: expect.objectContaining({ route: '/terms', code: 'terms_of_use' }),
      }),
    );
    expect(add).toHaveBeenCalledWith(JOBS.legalChangeNotify, {
      versionId: VERSION_ID,
      afterUserId: uid(2),
    });

    const r2 = await runLegalChangeNotify(d, { versionId: VERSION_ID, afterUserId: uid(2) }, ctx);
    expect(r2).toEqual({ users: 1, notified: 1, next: false });
    expect(notify).toHaveBeenCalledTimes(3);
    expect(add).toHaveBeenCalledTimes(1);
  });

  it("artist shartnomasi — faqat faol artist a'zolari; chop etilmagan versiya — jim o'tkaziladi", async () => {
    const a = deps({ users: [{ id: uid(1), locale: 'uz-Latn' }], audience: 'artist' });
    await runLegalChangeNotify(a.d, { versionId: VERSION_ID, afterUserId: null }, ctx);
    expect(a.findMany.mock.calls[0][0].where.artistMemberships).toBeDefined();
    expect(a.notify.mock.calls[0]![1].data.route).toBe('/terms');

    const r = deps({ users: [{ id: uid(1), locale: 'uz-Latn' }], status: 'retired' });
    expect(
      await runLegalChangeNotify(r.d, { versionId: VERSION_ID, afterUserId: null }, ctx),
    ).toMatchObject({ users: 0, skipped: 'version_not_published' });
    expect(r.notify).not.toHaveBeenCalled();
  });

  it('shablon matni 4 tilda (email/push)', () => {
    // ISO sana parametri tilga mos o'qiladigan shaklda (Toshkent vaqti, o'zbek oylari ICU'siz)
    const expected: Record<string, string> = {
      'uz-Latn': '25-yanvar, 2027',
      'uz-Cyrl': '25-январ, 2027',
      ru: '25 января 2027',
      en: '25 January 2027',
    };
    for (const l of ['uz-Latn', 'uz-Cyrl', 'ru', 'en']) {
      const t = renderText('notifications.legal_update', l, { document: 'X', date: '2027-01-25' });
      expect(t.body).toContain(expected[l]);
      expect(t.title).toContain('X');
    }
  });
});
