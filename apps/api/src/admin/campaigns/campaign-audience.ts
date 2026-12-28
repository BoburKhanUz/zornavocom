import { Prisma } from '@prisma/client';
import type { pushAudienceSchema } from '@zornavo/shared';
import type { z } from 'zod';

export type Audience = z.infer<typeof pushAudienceSchema>;

/**
 * Kampaniya auditoriyasi — API (hajmni oldindan ko'rish) va worker (yuborish) uchun BITTA manba: admin tanlagan
 * segment xabar kimga ketishini aniq belgilaydi. `u` — users jadvali.
 */
function baseConds(a: Audience): Prisma.Sql[] {
  const conds: Prisma.Sql[] = [Prisma.sql`u.deleted_at IS NULL`, Prisma.sql`u.status = 'active'`];
  if (a.segment === 'free')
    conds.push(Prisma.sql`(u.premium_until IS NULL OR u.premium_until < now())`);
  if (a.segment === 'premium') conds.push(Prisma.sql`u.premium_until >= now()`);
  if (a.segment === 'inactive7')
    conds.push(
      Prisma.sql`(u.last_active_at IS NULL OR u.last_active_at < now() - interval '7 days')`,
    );
  if (a.segment === 'artists')
    conds.push(Prisma.sql`EXISTS (SELECT 1 FROM artist_members am WHERE am.user_id = u.id)`);
  if (a.inactiveDays)
    conds.push(
      Prisma.sql`(u.last_active_at IS NULL OR u.last_active_at < now() - make_interval(days => ${a.inactiveDays}::int))`,
    );
  if (a.plans.length) {
    conds.push(Prisma.sql`EXISTS (SELECT 1 FROM subscriptions s JOIN plans p ON p.id = s.plan_id
      WHERE s.user_id = u.id AND s.status IN ('active','trialing','past_due') AND p.code = ANY(${a.plans}::text[]))`);
  }
  return conds;
}

const PLATFORM = Prisma.sql`COALESCE(dv.platform::text, CASE t.provider WHEN 'apns' THEN 'ios' WHEN 'web_push' THEN 'web' ELSE 'android' END)`;

/** Foydalanuvchi shartlari (worker shu bilan tanlaydi). Platforma — faol push tokenli qurilma bo'yicha. */
export function userConds(a: Audience): Prisma.Sql {
  const conds = baseConds(a);
  if (a.locales.length) conds.push(Prisma.sql`u.locale = ANY(${a.locales}::text[])`);
  if (a.platforms.length)
    conds.push(Prisma.sql`EXISTS (SELECT 1 FROM push_tokens t LEFT JOIN devices dv ON dv.id = t.device_id
      WHERE t.user_id = u.id AND t.revoked_at IS NULL AND ${PLATFORM} = ANY(${a.platforms}::text[]))`);
  return Prisma.join(conds, ' AND ');
}

/** Botni ulagan va aksiya/yangiliklarga rozilik bergan (marketing — faqat rozilik bilan). */
export const telegramReach = Prisma.sql`EXISTS (SELECT 1 FROM telegram_chats tc
    WHERE tc.user_id = u.id AND tc.blocked_at IS NULL)
  AND EXISTS (SELECT 1 FROM notification_preferences np
    WHERE np.user_id = u.id AND np.type = 'marketing' AND np.channel = 'telegram' AND np.enabled)`;

/** Push auditoriyasi: faol tokenlar × foydalanuvchi shartlari. Ustunlar: user_id, loc, plat. */
export function audienceSql(a: Audience): Prisma.Sql {
  const loc = Prisma.sql`COALESCE(t.locale, u.locale)`;
  const conds = [Prisma.sql`t.revoked_at IS NULL`, ...baseConds(a)];
  if (a.locales.length) conds.push(Prisma.sql`${loc} = ANY(${a.locales}::text[])`);
  if (a.platforms.length) conds.push(Prisma.sql`${PLATFORM} = ANY(${a.platforms}::text[])`);
  return Prisma.sql`SELECT t.user_id, ${loc} AS loc, ${PLATFORM} AS plat
    FROM push_tokens t JOIN users u ON u.id = t.user_id LEFT JOIN devices dv ON dv.id = t.device_id
    WHERE ${Prisma.join(conds, ' AND ')}`;
}
