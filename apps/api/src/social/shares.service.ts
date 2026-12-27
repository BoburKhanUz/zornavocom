import { Injectable } from '@nestjs/common';
import { Prisma, type ShareChannel } from '@prisma/client';
import type { ShareLink, ShareMeta, ShareableType } from '@zornavo/shared';
import { randomInt } from 'node:crypto';
import {
  ALBUM_INCLUDE,
  CatalogService,
  TRACK_INCLUDE,
  visibleAlbum,
  visibleTrack,
} from '../catalog/catalog.service';
import { Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import { AppConfig } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const shortCode = (len = 8) => {
  let s = '';
  // randomInt — bir tekis taqsimot (bayt % 62 birinchi belgilarni ko'proq chiqarardi).
  for (let i = 0; i < len; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
};
const clip = (s: string | null | undefined, n = 300) =>
  s ? (s.length > n ? `${s.slice(0, n - 1)}…` : s) : null;

/**
 * Ulashish: ommaviy OG metama'lumot (web `zornavo.com` server-render qiladi) va qisqa havolalar (`/s/<code>`).
 * Faqat ommaviy obyektlar: chiqarilgan trek/albom, faol artist, public yoki e'lon qilingan tahririy pleylist.
 */
@Injectable()
export class SharesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly config: AppConfig,
  ) {}

  private web(path: string) {
    return `${this.config.get('WEB_PUBLIC_URL').replace(/\/$/, '')}${path}`;
  }

  private img(key: string | null | undefined) {
    return publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), key);
  }

  async meta(type: ShareableType, id: string): Promise<ShareMeta> {
    const notFound = () => Errors.notFound('Topilmadi');
    switch (type) {
      case 'track': {
        const t = await this.prisma.track.findFirst({
          where: { id, ...visibleTrack(false) },
          include: TRACK_INCLUDE,
        });
        if (!t) throw notFound();
        const s = this.catalog.toTrack(t);
        return {
          type,
          id,
          title: s.title,
          subtitle: s.artists.map((a) => a.name).join(', ') || null,
          description: s.album ? s.album.title : null,
          imageUrl: s.coverUrl,
          url: this.web(`/track/${id}`),
          explicit: s.explicit,
          durationSec: s.durationSec,
          artists: s.artists,
        };
      }
      case 'album': {
        const a = await this.prisma.album.findFirst({
          where: { id, ...visibleAlbum(false) },
          include: ALBUM_INCLUDE,
        });
        if (!a) throw notFound();
        const s = this.catalog.toAlbum(a);
        return {
          type,
          id,
          title: s.title,
          subtitle: s.artists.map((x) => x.name).join(', ') || null,
          description: clip(a.description) ?? (s.releaseDate ? s.releaseDate.slice(0, 4) : null),
          imageUrl: s.coverUrl,
          url: this.web(`/album/${id}`),
          explicit: a.explicit,
          durationSec: a.durationSec || null,
          artists: s.artists,
        };
      }
      case 'artist': {
        const a = await this.prisma.artist.findFirst({
          where: { id, deletedAt: null, status: 'active' },
          include: { avatar: { select: { storageKey: true } } },
        });
        if (!a) throw notFound();
        const s = this.catalog.toArtist(a);
        return {
          type,
          id,
          title: a.name,
          subtitle: null,
          description: clip(a.bio),
          imageUrl: s.avatarUrl,
          url: this.web(`/artist/${id}`),
          explicit: false,
          durationSec: null,
          artists: [s],
        };
      }
      case 'playlist': {
        const now = new Date();
        const p = await this.prisma.playlist.findFirst({
          where: {
            id,
            deletedAt: null,
            OR: [
              { kind: 'user', visibility: 'public' },
              {
                kind: 'editorial',
                editorialStatus: 'published',
                OR: [{ publishAt: null }, { publishAt: { lte: now } }],
              },
            ],
          },
          include: {
            owner: { select: { displayName: true } },
            cover: { select: { storageKey: true } },
          },
        });
        if (!p) throw notFound();
        return {
          type,
          id,
          title: p.title,
          subtitle: p.owner?.displayName ?? 'ZoʻrNavo',
          description: clip(p.description),
          imageUrl: this.img(p.cover?.storageKey),
          url: this.web(`/playlist/${id}`),
          explicit: false,
          durationSec: p.durationSec || null,
          artists: [],
        };
      }
    }
  }

  async create(
    userId: string,
    input: { targetType: ShareableType; targetId: string; channel: ShareChannel },
  ): Promise<ShareLink> {
    const meta = await this.meta(input.targetType, input.targetId);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = shortCode();
      try {
        await this.prisma.share.create({
          data: {
            userId,
            targetType: input.targetType,
            targetId: input.targetId,
            channel: input.channel,
            shortCode: code,
          },
        });
        return { shortCode: code, url: this.web(`/s/${code}`), meta };
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      }
    }
    throw Errors.serviceUnavailable(
      'SHARE_CODE_EXHAUSTED',
      "Qisqa havola yaratilmadi, qayta urinib ko'ring",
    );
  }

  async resolve(code: string) {
    if (!/^[0-9A-Za-z]{4,16}$/.test(code)) throw Errors.notFound('Havola topilmadi');
    const s = await this.prisma.share.findUnique({
      where: { shortCode: code },
      select: { id: true, targetType: true, targetId: true },
    });
    if (!s || !['track', 'album', 'playlist', 'artist'].includes(s.targetType))
      throw Errors.notFound('Havola topilmadi');
    const type = s.targetType as ShareableType;
    await this.meta(type, s.targetId); // obyekt hali ham ommaviymi
    await this.prisma.share.update({ where: { id: s.id }, data: { clickCount: { increment: 1 } } });
    const path = `/${type}/${s.targetId}`;
    return { targetType: type, targetId: s.targetId, path, url: this.web(path) };
  }
}
