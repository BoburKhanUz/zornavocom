import { Prisma } from '@prisma/client';
import type { NotificationsService } from '../../../api/src/notifications/notifications.service';
import type { PrismaService } from '../../../api/src/prisma/prisma.service';
import { AVAILABLE_TYPES } from '../../../api/src/royalty/royalty-ledger.service';
import type { SettingsService } from '../../../api/src/settings/settings.service';
import type { JobContext } from '../common/job-runner';

export interface ArtistWeeklyDeps {
  prisma: PrismaService;
  settings: Pick<SettingsService, 'get'>;
  notifications: Pick<NotificationsService, 'notify'>;
  studioUrl: string;
}

const DAY = 86_400_000;
const BATCH = 200;
/** Toshkent UTC+5, yozgi vaqt yo'q. */
const TASHKENT_MS = 5 * 3_600_000;

/** O'tgan to'liq hafta (dushanba–yakshanba, Toshkent). `to` — kirmaydi. */
export function lastWeek(now: Date): { prev: Date; from: Date; to: Date } {
  const day = Math.floor((now.getTime() + TASHKENT_MS) / DAY) * DAY;
  const mondayOffset = (new Date(day).getUTCDay() + 6) % 7;
  const to = day - mondayOffset * DAY;
  return { prev: new Date(to - 14 * DAY), from: new Date(to - 7 * DAY), to: new Date(to) };
}

/** 12 345 — barcha tillarda bir xil o'qiladi. */
export const groupDigits = (n: number | bigint) =>
  String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

/** «1 240 (+12%)»; o'tgan hafta kam bo'lsa (<10 ijro) foiz chalg'itadi — faqat son. */
export function playsText(plays: number, before: number): string {
  if (before < 10) return groupDigits(plays);
  const pct = Math.round(((plays - before) / before) * 100);
  return `${groupDigits(plays)} (${pct > 0 ? '+' : pct < 0 ? '−' : ''}${groupDigits(Math.abs(pct))}%)`;
}

interface Row {
  id: string;
  name: string;
  plays: number;
  before: number;
  followers: number;
  track: string | null;
}

/**
 * Har dushanba: artist kabineti a'zolariga o'tgan hafta hisoboti (tinglashlar, yangi obunachilar, eng ko'p tinglangan
 * qo'shiq; egasiga — hisobidagi mavjud balans). Haftada bironta ham tinglash bo'lmasa xabar yuborilmaydi.
 * Daromad oylik hisoblanadi, shuning uchun "haftalik daromad" yozilmaydi — faqat haqiqiy balans.
 * `dedupeKey` hafta bo'yicha — vazifa qayta bajarilsa ham ikkinchi xabar ketmaydi.
 */
export async function runArtistWeekly(
  deps: ArtistWeeklyDeps,
  now: Date,
  ctx: Pick<JobContext, 'log'>,
): Promise<{ artists: number; notified: number; skipped?: string }> {
  if (!(await deps.settings.get('artist_weekly_report_enabled')))
    return { artists: 0, notified: 0, skipped: 'disabled' };
  const w = lastWeek(now);
  const [prev, from, to] = [w.prev, w.from, w.to].map((d) => d.toISOString().slice(0, 10));
  let after = '00000000-0000-0000-0000-000000000000';
  let artists = 0;
  let notified = 0;
  for (;;) {
    const rows = await deps.prisma.$queryRaw<Row[]>(Prisma.sql`
      WITH s AS (
        SELECT a.id, a.name,
               coalesce(sum(d.plays) FILTER (WHERE d.date >= ${from}::date), 0)::int AS plays,
               coalesce(sum(d.plays) FILTER (WHERE d.date < ${from}::date), 0)::int AS before,
               coalesce(sum(d.new_followers) FILTER (WHERE d.date >= ${from}::date), 0)::int AS followers
        FROM artists a JOIN daily_artist_stats d ON d.artist_id = a.id
        WHERE d.date >= ${prev}::date AND d.date < ${to}::date AND a.id > ${after}::uuid
          AND a.deleted_at IS NULL AND a.status = 'active'
          AND EXISTS (SELECT 1 FROM artist_members m WHERE m.artist_id = a.id)
        GROUP BY a.id, a.name
        HAVING sum(d.plays) FILTER (WHERE d.date >= ${from}::date) > 0
        ORDER BY a.id LIMIT ${BATCH}
      )
      SELECT s.*, top.title AS track FROM s
      LEFT JOIN LATERAL (
        SELECT t.title FROM (SELECT DISTINCT track_id FROM track_artists WHERE artist_id = s.id) ta
        JOIN daily_track_stats d ON d.track_id = ta.track_id
        JOIN tracks t ON t.id = ta.track_id AND t.deleted_at IS NULL
        WHERE d.date >= ${from}::date AND d.date < ${to}::date
        GROUP BY t.id, t.title HAVING sum(d.plays) > 0
        ORDER BY sum(d.plays) DESC, t.id LIMIT 1
      ) top ON true
      ORDER BY s.id`);
    if (!rows.length) break;
    after = rows[rows.length - 1]!.id;
    const ids = rows.map((r) => r.id);
    const [members, balances] = await Promise.all([
      deps.prisma.artistMember.findMany({
        where: { artistId: { in: ids }, user: { status: 'active', deletedAt: null } },
        select: { artistId: true, userId: true, role: true },
      }),
      deps.prisma.ledgerEntry.groupBy({
        by: ['artistId'],
        where: {
          artistId: { in: ids },
          holderType: 'artist',
          currency: 'UZS',
          type: { in: AVAILABLE_TYPES },
        },
        _sum: { amountMinor: true },
      }),
    ]);
    for (const r of rows) {
      artists++;
      const sum = balances.find((b) => b.artistId === r.id)?._sum.amountMinor ?? 0n;
      const params = {
        artist: r.name,
        plays: playsText(r.plays, r.before),
        followers: groupDigits(r.followers),
        track: r.track ?? '—',
      };
      for (const m of members.filter((x) => x.artistId === r.id)) {
        // Pul faqat egasiga: menejer balansni ko'rmaydi.
        const money = m.role === 'owner' && sum >= 100n;
        try {
          await deps.notifications.notify(m.userId, {
            type: 'artist_weekly',
            titleKey: money ? 'notifications.artist.weekly_balance' : 'notifications.artist.weekly',
            params: money ? { ...params, balance: groupDigits(sum / 100n) } : params,
            data: { url: deps.studioUrl, artistId: r.id, week: from },
            dedupeKey: `artist-weekly:${from}:${r.id}:${m.userId}`,
          });
          notified++;
        } catch (err) {
          ctx.log.warn({ artistId: r.id, err: (err as Error).message }, 'haftalik hisobot ketmadi');
        }
      }
    }
    if (rows.length < BATCH) break;
  }
  return { artists, notified };
}
