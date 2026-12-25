import type { Prisma } from '@prisma/client';
import { JOBS, legalDocByCode, type ParsedJobPayload } from '@zornavo/shared';
import type { NotificationsService } from '../../../api/src/notifications/notifications.service';
import type { PrismaService } from '../../../api/src/prisma/prisma.service';
import type { SettingsService } from '../../../api/src/settings/settings.service';
import type { JobContext } from '../common/job-runner';
import type { QueueService } from '../common/queues';

export interface LegalChangeDeps {
  prisma: PrismaService;
  settings: SettingsService;
  notifications: Pick<NotificationsService, 'notify'>;
  queues: Pick<QueueService, 'add'>;
}

/** Bir vaqtda nechta foydalanuvchiga `notify()` (DB ulanishlar havzasini to'ldirmaslik uchun). */
const PARALLEL = 25;

/**
 * Huquqiy hujjat yangi versiyasi haqida xabar (Elektron tijorat qonuni 13²: kamida 30 kun oldin). Har bo'lak —
 * `release_fanout_chunk_size` ta faol foydalanuvchi (keyset: userId bo'yicha); har biriga `NotificationsService.notify`
 * (inbox + email, `system` turi — sozlama bilan o'chirib bo'lmaydi), deterministik dedupeKey — qayta bajarishda dublikat
 * yo'q. Keyingi bo'lak alohida vazifa. Auditoriya: tinglovchi hujjatlari — barcha faol foydalanuvchilar; artist/leybl/
 * reklama beruvchi shartnomasi — faqat shu kabinet a'zolari.
 */
export async function runLegalChangeNotify(
  deps: LegalChangeDeps,
  data: ParsedJobPayload<typeof JOBS.legalChangeNotify>,
  ctx: Pick<JobContext, 'log'>,
): Promise<{ users: number; notified: number; next: boolean; skipped?: string }> {
  const v = await deps.prisma.contractVersion.findUnique({
    where: { id: data.versionId },
    select: {
      id: true,
      version: true,
      status: true,
      effectiveAt: true,
      publishedAt: true,
      template: { select: { code: true, audience: true, titleI18n: true, isActive: true } },
    },
  });
  if (!v || v.status !== 'published' || !v.template.isActive)
    return { users: 0, notified: 0, next: false, skipped: 'version_not_published' };

  const audienceWhere: Prisma.UserWhereInput =
    v.template.audience === 'artist'
      ? { artistMemberships: { some: { artist: { deletedAt: null, status: 'active' } } } }
      : v.template.audience === 'label'
        ? { labelMemberships: { some: { label: { deletedAt: null, status: 'active' } } } }
        : v.template.audience === 'advertiser'
          ? { advertiserMemberships: { some: {} } }
          : {};
  const chunk = await deps.settings.get('release_fanout_chunk_size');
  const users = await deps.prisma.user.findMany({
    where: {
      deletedAt: null,
      status: 'active',
      ...audienceWhere,
      ...(data.afterUserId ? { id: { gt: data.afterUserId } } : {}),
    },
    select: { id: true, locale: true },
    orderBy: { id: 'asc' },
    take: chunk,
  });

  const titles = (v.template.titleI18n ?? {}) as Record<string, string>;
  const doc = legalDocByCode(v.template.code);
  const route = doc ? `/${doc.slug}` : '/contracts';
  const effectiveAt = (v.effectiveAt ?? v.publishedAt ?? new Date()).toISOString();
  let notified = 0;
  for (let i = 0; i < users.length; i += PARALLEL) {
    const res = await Promise.all(
      users.slice(i, i + PARALLEL).map((u) =>
        deps.notifications.notify(u.id, {
          type: 'system',
          titleKey: 'notifications.legal_update',
          params: {
            document: titles[u.locale] ?? titles['uz-Latn'] ?? v.template.code,
            date: effectiveAt.slice(0, 10),
            version: v.version,
          },
          data: { route, code: v.template.code, versionId: v.id, effectiveAt },
          dedupeKey: `legal:${v.id}:${u.id}`,
          channels: ['email'],
        }),
      ),
    );
    notified += res.length;
  }

  const next = users.length === chunk;
  if (next) {
    const last = users[users.length - 1].id;
    await deps.queues.add(JOBS.legalChangeNotify, { versionId: v.id, afterUserId: last });
  }
  ctx.log.info(
    { versionId: v.id, code: v.template.code, users: users.length, next },
    "huquqiy hujjat o'zgarishi: bildirishnoma bo'lagi",
  );
  return { users: users.length, notified, next };
}
