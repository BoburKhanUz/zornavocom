import { Injectable } from '@nestjs/common';
import { DISCOVERY_CACHE_TAGS, type TrackLyrics } from '@zornavo/shared';
import { Errors } from '../../common/errors/app-exception';
import { PrismaService } from '../../prisma/prisma.service';
import { cyrillicToLatin, hasCyrillic, latinToCyrillic } from '../../search/transliterate';
import { CatalogReadService, UUID_RE } from '../common/catalog-read.service';
import { DiscoveryCacheService } from '../common/discovery-cache.service';
import type { Viewer } from '../common/viewer';

type Line = { timeMs: number | null; text: string };

/** LRC: `[mm:ss.xx]matn`, bir qatorda bir nechta vaqt belgisi bo'lishi mumkin; `[ar:…]` kabi teglar tashlanadi. */
export function parseLrc(lrc: string): Line[] {
  const out: Line[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) {
      const frac = m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) : 0;
      out.push({ timeMs: Number(m[1]) * 60_000 + Number(m[2]) * 1000 + frac, text });
    }
  }
  return out.sort((a, b) => (a.timeMs ?? 0) - (b.timeMs ?? 0));
}

/** `synced_lines` JSON: [{t, text}] yoki [{timeMs, text}]. */
function fromSyncedLines(json: unknown): Line[] | null {
  if (!Array.isArray(json)) return null;
  const lines = json.flatMap((l) => {
    if (!l || typeof l !== 'object') return [];
    const o = l as Record<string, unknown>;
    const t = typeof o.t === 'number' ? o.t : typeof o.timeMs === 'number' ? o.timeMs : null;
    return typeof o.text === 'string' && t !== null && t >= 0
      ? [{ timeMs: Math.round(t), text: o.text }]
      : [];
  });
  return lines.length ? lines.sort((a, b) => a.timeMs - b.timeMs) : null;
}

const langBase = (l: string) => l.toLowerCase().split('-')[0];

/**
 * Qo'shiq matni: oddiy va sinxron (LRC) — trek va til bo'yicha. Til tanlovi: `?lang=` → foydalanuvchi tili →
 * o'zbekcha → birinchi mavjud. O'zbek matni faqat bir yozuvda bo'lsa, boshqa yozuv (lotin ⇄ kirill)
 * transliteratsiya bilan beriladi. Trek ko'rinish qoidalari (explicit, hudud) qo'llanadi.
 */
@Injectable()
export class LyricsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly read: CatalogReadService,
    private readonly cache: DiscoveryCacheService,
  ) {}

  async get(trackId: string, lang: string | undefined, viewer: Viewer): Promise<TrackLyrics> {
    if (!UUID_RE.test(trackId)) throw Errors.notFound('Trek topilmadi');
    const visible = await this.prisma.track.count({
      where: { AND: [{ id: trackId }, this.read.visibleTrackWhere(viewer)] },
    });
    if (!visible) throw Errors.notFound('Trek topilmadi');
    const want = lang ?? viewer.locale;
    return this.cache.wrap(
      `lyrics:${trackId}:${want.toLowerCase()}`,
      [DISCOVERY_CACHE_TAGS.lyrics(trackId), DISCOVERY_CACHE_TAGS.catalog],
      3600,
      async () => {
        const all = await this.prisma.lyrics.findMany({
          where: { trackId, status: 'published', deletedAt: null },
          select: { language: true, plainText: true, syncedLrc: true, syncedLines: true },
          orderBy: { language: 'asc' },
        });
        if (!all.length) throw Errors.notFound("Qo'shiq matni topilmadi", 'LYRICS_NOT_FOUND');
        const available = all.map((l) => l.language);
        const uz = all.find((l) => langBase(l.language) === 'uz');
        const exact = all.find((l) => l.language.toLowerCase() === want.toLowerCase());
        const sameBase = all.find((l) => langBase(l.language) === langBase(want));
        // So'ralgan o'zbek yozuvi yo'q, lekin boshqasi bor — transliteratsiya.
        const wantCyrl = want.toLowerCase() === 'uz-cyrl';
        const wantLatn = want.toLowerCase() === 'uz-latn';
        let chosen = exact;
        let translit: 'toCyrl' | 'toLatn' | null = null;
        if (!chosen && (wantCyrl || wantLatn) && sameBase) {
          const text = sameBase.plainText ?? sameBase.syncedLrc ?? '';
          const isCyr = hasCyrillic(text);
          chosen = sameBase;
          if (wantCyrl && !isCyr) translit = 'toCyrl';
          if (wantLatn && isCyr) translit = 'toLatn';
        }
        chosen ??= sameBase ?? uz ?? all[0];
        const conv = (s: string) =>
          translit === 'toCyrl'
            ? latinToCyrillic(s)
            : translit === 'toLatn'
              ? cyrillicToLatin(s)
              : s;
        const synced =
          fromSyncedLines(chosen.syncedLines) ??
          (chosen.syncedLrc ? parseLrc(chosen.syncedLrc) : null);
        const plain = chosen.plainText ?? (synced ? synced.map((l) => l.text).join('\n') : null);
        const lines: Line[] = synced?.length
          ? synced
          : (plain ?? '').split(/\r?\n/).map((text) => ({ timeMs: null, text }));
        const language =
          translit === 'toCyrl' ? 'uz-Cyrl' : translit === 'toLatn' ? 'uz-Latn' : chosen.language;
        const languages = new Set(available);
        if (uz) ['uz-Latn', 'uz-Cyrl'].forEach((l) => languages.add(l));
        return {
          trackId,
          language,
          availableLanguages: [...languages],
          synced: Boolean(synced?.length),
          lines: lines.map((l) => ({ timeMs: l.timeMs, text: conv(l.text) })),
          plain: plain === null ? null : conv(plain),
          lrc: chosen.syncedLrc && !translit ? chosen.syncedLrc : null,
        };
      },
    );
  }
}
