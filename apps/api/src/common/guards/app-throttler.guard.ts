import { Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerRequest } from '@nestjs/throttler';
import type { FastifyRequest } from 'fastify';
import { isIP } from 'node:net';
import { clientIp } from '../http/request-meta';

/** Web SSR barcha mehmon va botlar nomidan bitta IP'dan o'qiydi — unga shuncha marta ko'p limit. */
export const INTERNAL_READ_MULTIPLIER = 25;

const PRIVATE_V4 = /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const PROXY_HEADERS = ['x-forwarded-for', 'cf-connecting-ip', 'x-real-ip', 'forwarded'];

/**
 * Ichki tarmoqdagi o'z xizmatimizdan (web konteyneri) kelgan o'qish so'rovi: soket manzili xususiy va proksi
 * sarlavhasi yo'q. Tashqi so'rov Caddy/Traefik orqali keladi — ular har doim `X-Forwarded-For` qo'yadi, klient uni
 * olib tashlay olmaydi. Yozish so'rovlari va sessiyali so'rovlar bu yerga kirmaydi.
 */
export function isInternalRead(
  req: Pick<FastifyRequest, 'method' | 'headers'> & { socket?: { remoteAddress?: string } },
): boolean {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (PROXY_HEADERS.some((h) => req.headers[h] !== undefined)) return false;
  if (req.headers.authorization !== undefined || req.headers.cookie !== undefined) return false;
  const ip = (req.socket?.remoteAddress ?? '').replace(/^::ffff:/, '');
  return isIP(ip) === 4 && PRIVATE_V4.test(ip);
}

/** Global cheklov kaliti — haqiqiy klient IP (CF-Connecting-IP, faqat ishonchli proksi ortida). */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    return clientIp(req as unknown as FastifyRequest) ?? 'unknown';
  }

  protected override async handleRequest(props: ThrottlerRequest): Promise<boolean> {
    const req = props.context.switchToHttp().getRequest<FastifyRequest>();
    return super.handleRequest(
      isInternalRead(req) ? { ...props, limit: props.limit * INTERNAL_READ_MULTIPLIER } : props,
    );
  }
}
