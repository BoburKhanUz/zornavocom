import { Injectable } from '@nestjs/common';
import { publicMediaUrl } from '../../common/http/media-url';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';

/** Admin javoblari uchun yordamchi: foydalanuvchi nomlari, ommaviy rasm havolalari. */
@Injectable()
export class AdminViewHelper {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  async userNames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
    const uniq = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    if (!uniq.length) return new Map();
    const rows = await this.prisma.user.findMany({
      where: { id: { in: uniq } },
      select: { id: true, displayName: true },
    });
    return new Map(rows.map((r) => [r.id, r.displayName]));
  }

  async assetUrls(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
    const uniq = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    if (!uniq.length) return new Map();
    const rows = await this.prisma.mediaAsset.findMany({
      where: { id: { in: uniq }, deletedAt: null },
      select: { id: true, storageKey: true },
    });
    const base = this.config.get('CDN_PUBLIC_URL');
    return new Map(rows.map((r) => [r.id, publicMediaUrl(base, r.storageKey) ?? '']));
  }
}

/** Slug: lotin harflari, raqamlar va chiziqcha (o'zbek apostroflari olib tashlanadi). */
export function slugify(input: string): string {
  const s = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ʻʼ'‘’`]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return s.length >= 2 ? s : `item-${Date.now().toString(36)}`;
}

/** {from,to} diff: faqat haqiqatan o'zgargan maydonlar. */
export function diffOf<T extends Record<string, unknown>>(
  before: T,
  patch: Partial<T>,
): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const from = before[k];
    const norm = (x: unknown) =>
      x instanceof Date ? x.toISOString() : typeof x === 'bigint' ? x.toString() : x;
    if (JSON.stringify(norm(from)) !== JSON.stringify(norm(v)))
      out[k] = { from: norm(from), to: norm(v) };
  }
  return out;
}

export const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
