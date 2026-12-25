import { CanActivate, ExecutionContext, Injectable, Logger } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { BlockList, isIP } from 'node:net';
import { Errors } from '../../common/errors/app-exception';
import { clientIp } from '../../common/http/request-meta';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';

const CACHE_MS = 15_000;

/** `10.0.0.0/8`, `1.2.3.4`, `2001:db8::/32` → BlockList'ga qo'shadi. Noto'g'ri qiymat — e'tiborsiz. */
export function buildBlockList(cidrs: readonly string[]): BlockList {
  const bl = new BlockList();
  for (const raw of cidrs) {
    const [addr, bits] = raw.trim().split('/');
    const family = isIP(addr ?? '');
    if (!family) continue;
    const type = family === 6 ? 'ipv6' : 'ipv4';
    if (bits === undefined) bl.addAddress(addr!, type);
    else bl.addSubnet(addr!, Number(bits), type);
  }
  return bl;
}

export function ipAllowed(ip: string | null | undefined, bl: BlockList): boolean {
  if (!ip) return false;
  const norm = ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
  const family = isIP(norm);
  return family !== 0 && bl.check(norm, family === 6 ? 'ipv6' : 'ipv4');
}

/**
 * Admin IP ro'yxati (global guard, faqat `/admin/*` marshrutlari). Yoqilgan bo'ladi, agar:
 *   1) `admin_ip_allowlist_enabled` sozlamasi true (to'rt ko'z bilan yoqiladi), VA
 *   2) `ip_allowlist` da muddati o'tmagan `scope='admin'` yozuvi bor.
 * Ro'yxatdan tashqari IP → 403 `IP_NOT_ALLOWED`. `/auth/*` (kirish, 2FA) cheklanmaydi.
 *
 * Super admin bloklanib qolmasligi (bootstrap) uchun:
 *   - ro'yxat bo'sh bo'lsa cheklov ishlamaydi (yangi o'rnatish va seed'dan keyin doim kirish bor);
 *   - ro'yxatni o'zgartirish so'rovi so'rovchining joriy IP'si natijaviy ro'yxatdan chiqib qolsa rad etiladi (`LOCKOUT_PREVENTED`);
 *   - favqulodda: serverda `ADMIN_IP_ALLOWLIST_BREAK_GLASS=true` muhit o'zgaruvchisi bilan API qayta ishga tushirilsa,
 *     cheklov o'chadi (logga ogohlantirish yoziladi) — super admin kirib ro'yxatni tuzatadi, so'ng o'zgaruvchi olib tashlanadi.
 */
@Injectable()
export class IpAllowlistGuard implements CanActivate {
  private readonly logger = new Logger(IpAllowlistGuard.name);
  private cache: { at: number; enabled: boolean; list: BlockList | null } | null = null;
  private readonly breakGlass: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    config: AppConfig,
  ) {
    this.breakGlass = config.get('ADMIN_IP_ALLOWLIST_BREAK_GLASS');
    if (this.breakGlass)
      this.logger.warn("ADMIN_IP_ALLOWLIST_BREAK_GLASS=true — admin IP cheklovi O'CHIRILGAN");
  }

  invalidate(): void {
    this.cache = null;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http' || this.breakGlass) return true;
    const req = context.switchToHttp().getRequest<FastifyRequest>();
    const path = (req.url ?? '').split('?')[0] ?? '';
    if (path !== '/admin' && !path.startsWith('/admin/')) return true;
    const state = await this.state();
    if (!state.enabled || !state.list) return true;
    if (ipAllowed(clientIp(req), state.list)) return true;
    throw Errors.forbidden('Bu IP manzildan admin panelga kirish taqiqlangan', 'IP_NOT_ALLOWED');
  }

  async state(): Promise<{ enabled: boolean; list: BlockList | null }> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache;
    const enabled = await this.settings.get('admin_ip_allowlist_enabled');
    let list: BlockList | null = null;
    if (enabled) {
      const rows = await this.prisma.$queryRaw<Array<{ cidr: string }>>`
        SELECT cidr::text AS cidr FROM ip_allowlist WHERE scope = 'admin' AND (expires_at IS NULL OR expires_at > now())`;
      list = rows.length ? buildBlockList(rows.map((r) => r.cidr)) : null;
    }
    this.cache = { at: Date.now(), enabled, list };
    return this.cache;
  }
}
