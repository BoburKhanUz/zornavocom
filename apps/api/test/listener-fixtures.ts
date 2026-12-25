import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { AudioQuality, Role } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { SessionService } from '../src/auth/session.service';
import { TokenService } from '../src/auth/token.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/settings/settings.service';
import type { SettingKey } from '../src/settings/settings.registry';

export interface TestUser {
  id: string;
  token: string;
  deviceId: string;
  headers: Record<string, string>;
}

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Foydalanuvchi + sessiya + access token (bearer). `X-Device-Id` sarlavhasi bilan. */
export async function makeUser(
  app: NestFastifyApplication,
  opts: { name?: string; roles?: Role[]; premium?: boolean; country?: string } = {},
): Promise<TestUser> {
  const prisma = app.get(PrismaService);
  const roles = opts.roles ?? ['listener'];
  const user = await prisma.user.create({
    data: {
      displayName: opts.name ?? `U ${uniq()}`,
      premiumUntil: opts.premium ? new Date(Date.now() + 30 * 86_400_000) : null,
      countryCode: opts.country ?? null,
      roles: { create: roles.map((role) => ({ role })) },
    },
  });
  const deviceId = `dev-${uniq()}-e2e`;
  const { session } = await app
    .get(SessionService)
    .create(
      user.id,
      {
        ip: '127.0.0.1',
        userAgent: 'Zornavo-e2e/1.0',
        requestId: 'e2e',
        deviceInstallId: deviceId,
      },
      'bearer',
      { platform: 'android' },
    );
  const token = app
    .get(TokenService)
    .signAccess({
      sub: user.id,
      sid: session.id,
      roles,
      mfa: false,
      mfae: false,
      tv: user.tokenVersion,
    });
  return {
    id: user.id,
    token,
    deviceId,
    headers: {
      authorization: `Bearer ${token}`,
      'x-device-id': deviceId,
      'user-agent': 'Zornavo-e2e/1.0',
    },
  };
}

export async function setSetting(
  app: NestFastifyApplication,
  key: SettingKey,
  value: unknown,
): Promise<void> {
  await app.get(SettingsService).set(key, value);
}

export interface CatalogFixture {
  artistId: string;
  artist2Id: string;
  albumId: string;
  trackIds: string[];
  explicitTrackId: string;
}

/** Artist, albom va HLS variantlari tayyor bo'lgan e'lon qilingan treklar. */
export async function makeCatalog(app: NestFastifyApplication, n = 4): Promise<CatalogFixture> {
  const prisma = app.get(PrismaService);
  const s = uniq();
  const artist = await prisma.artist.create({ data: { slug: `art-${s}`, name: `Artist ${s}` } });
  const artist2 = await prisma.artist.create({ data: { slug: `art2-${s}`, name: `Artist2 ${s}` } });
  const album = await prisma.album.create({
    data: {
      slug: `alb-${s}`,
      title: `Album ${s}`,
      type: 'album',
      status: 'published',
      releaseDate: new Date('2026-01-01'),
      publishedAt: new Date(),
      rightsHolderType: 'artist',
      ownerArtistId: artist.id,
      artists: { create: { artistId: artist.id } },
    },
  });
  const trackIds: string[] = [];
  for (let i = 0; i < n + 1; i++) {
    const id = await makeTrack(app, {
      artistId: artist.id,
      slug: `trk-${s}-${i}`,
      explicit: i === n,
    });
    await prisma.releaseTrack.create({ data: { albumId: album.id, trackId: id, position: i + 1 } });
    trackIds.push(id);
  }
  return {
    artistId: artist.id,
    artist2Id: artist2.id,
    albumId: album.id,
    trackIds: trackIds.slice(0, n),
    explicitTrackId: trackIds[n],
  };
}

export async function makeTrack(
  app: NestFastifyApplication,
  opts: {
    artistId: string;
    slug?: string;
    explicit?: boolean;
    durationMs?: number;
    releaseAt?: Date;
    earlyAccessAt?: Date;
    qualities?: AudioQuality[];
  },
): Promise<string> {
  const prisma = app.get(PrismaService);
  const original = await prisma.mediaAsset.create({
    data: {
      kind: 'audio_original',
      usage: 'track_audio',
      status: 'ready',
      bucket: 'orig',
      storageKey: `orig/${randomUUID()}.wav`,
    },
  });
  const track = await prisma.track.create({
    data: {
      slug: opts.slug ?? `t-${uniq()}`,
      title: `Track ${opts.slug ?? uniq()}`,
      durationMs: opts.durationMs ?? 180_000,
      explicit: opts.explicit ?? false,
      status: 'published',
      publishedAt: new Date(),
      releaseAt: opts.releaseAt ?? null,
      earlyAccessAt: opts.earlyAccessAt ?? null,
      audioAssetId: original.id,
      rightsHolderType: 'artist',
      ownerArtistId: opts.artistId,
      artists: { create: { artistId: opts.artistId, role: 'primary' } },
    },
  });
  for (const q of opts.qualities ?? (['low', 'normal', 'high'] as AudioQuality[])) {
    await prisma.mediaAsset.create({
      data: {
        kind: 'audio_stream',
        usage: 'track_audio',
        status: 'ready',
        bucket: 'media',
        storageKey: `hls/${track.id}/${q}/index.m3u8`,
        audioQuality: q,
        parentId: original.id,
      },
    });
  }
  return track.id;
}
