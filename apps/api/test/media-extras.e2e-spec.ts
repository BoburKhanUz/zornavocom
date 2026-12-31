import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { MEDIA_PROCESSING_QUEUE } from '@zornavo/shared';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { ModerationService } from '../src/admin/moderation/moderation.service';
import type { AuthUser } from '../src/common/security/auth-user';
import { afterVideoProcessed } from '../src/media-extras/video-lifecycle';
import type Redis from 'ioredis';
import { YoutubeThumbnailService } from '../src/media-extras/youtube-thumbnail.service';
import { REDIS } from '../src/redis/redis.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { makeTrack, makeUser, setSetting, type TestUser } from './listener-fixtures';
import { fakeStorage, type FakeStorage } from './studio-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

const MEDIA = 'zornavo-media';

/** Klip/videolar va ringtonlar: studio (yaratish → moderatsiya), moderator qarori, tinglovchi (ko'rish, ijro, yuklab olish). */
describe('Videolar va ringtonlar API', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let storage: FakeStorage;
  let queue: Queue;
  let artist: TestUser;
  let stranger: TestUser;
  let labelOwner: TestUser;
  let listener: TestUser;
  let premium: TestUser;
  const ids: Record<string, string> = {};
  const moderator = (): AuthUser => ({
    id: ids.moderator,
    sessionId: randomUUID(),
    roles: ['staff'],
    mfa: true,
    mfaEnabled: true,
    via: 'bearer',
  });

  const upload = async (
    u: TestUser,
    kind: string,
    fileName: string,
    contentType: string,
    size = 4096,
  ): Promise<string> => {
    const r = await http({
      method: 'POST',
      url: '/studio/uploads',
      headers: u.headers,
      payload: { kind, fileName, contentType, size },
    });
    expect([r.statusCode, r.json().code]).toEqual([201, undefined]);
    const t = r.json();
    const a = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: t.uploadId } });
    let payload: unknown = {};
    if (t.mode === 'multipart') {
      storage.putParts(a.bucket, a.storageKey, size);
      payload = {
        parts: t.parts.map((p: { partNumber: number }) => ({
          partNumber: p.partNumber,
          etag: `"e${p.partNumber}"`,
        })),
      };
    } else storage.put(a.bucket, a.storageKey, size);
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/uploads/${t.uploadId}/complete`,
          headers: u.headers,
          payload,
        })
      ).statusCode,
    ).toBe(200);
    return t.uploadId;
  };

  /** Worker o'rniga: rington fayllari (mp3/m4r/ogg) tayyor. */
  const fakeRingtoneFiles = async (ringtoneId: string) => {
    for (const ext of ['mp3', 'm4r', 'ogg']) {
      await prisma.mediaAsset.create({
        data: {
          kind: 'audio_ringtone',
          usage: 'ringtone',
          status: 'ready',
          bucket: MEDIA,
          storageKey: `ringtones/${ringtoneId}/${randomUUID().slice(0, 8)}/ringtone.${ext}`,
          container: ext,
          ownerEntityType: 'ringtone',
          ownerEntityId: ringtoneId,
          metadata: { ringtoneId },
        },
      });
    }
  };

  const decide = async (
    targetType: 'video' | 'ringtone',
    targetId: string,
    decision: 'approve' | 'reject' | 'request_changes',
    note?: string,
  ) => {
    const item = await prisma.moderationItem.findFirstOrThrow({
      where: { targetType, targetId, status: { in: ['pending', 'in_review'] } },
    });
    const r = await app
      .get(ModerationService)
      .decide({ itemIds: [item.id], decision, note }, moderator());
    expect(r.results[0]).toMatchObject({ ok: true });
    return r.results[0].status;
  };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    storage = fakeStorage(app);
    await resetDb(prisma);
    queue = new Queue(MEDIA_PROCESSING_QUEUE, {
      connection: { url: process.env.REDIS_URL } as never,
    });
    await queue.obliterate({ force: true }).catch(() => undefined);

    artist = await makeUser(app, { roles: ['listener', 'artist'] });
    stranger = await makeUser(app, { roles: ['listener', 'artist'] });
    labelOwner = await makeUser(app, { roles: ['listener', 'label_member'] });
    listener = await makeUser(app);
    premium = await makeUser(app, { premium: true });
    ids.moderator = (await makeUser(app, { roles: ['staff'] })).id;

    const a = await prisma.artist.create({ data: { slug: 'clip-artist', name: 'Clip Artist' } });
    const other = await prisma.artist.create({
      data: { slug: 'other-clip-artist', name: 'Other' },
    });
    await prisma.artistMember.create({
      data: { artistId: a.id, userId: artist.id, role: 'owner' },
    });
    await prisma.artistMember.create({
      data: { artistId: other.id, userId: stranger.id, role: 'owner' },
    });
    const label = await prisma.label.create({
      data: { slug: 'clip-label', name: 'Clip Label', status: 'active' },
    });
    await prisma.labelMember.create({
      data: { labelId: label.id, userId: labelOwner.id, role: 'owner' },
    });
    Object.assign(ids, { artist: a.id, other: other.id, label: label.id });
    ids.track = await makeTrack(app, { artistId: a.id, slug: 'clip-track', durationMs: 120_000 });
    ids.otherTrack = await makeTrack(app, { artistId: other.id, slug: 'other-track' });
    const album = await prisma.album.create({
      data: {
        slug: 'clip-album',
        title: 'Clip Album',
        type: 'single',
        status: 'published',
        publishedAt: new Date(),
        rightsHolderType: 'artist',
        ownerArtistId: a.id,
        artists: { create: { artistId: a.id } },
      },
    });
    await prisma.releaseTrack.create({
      data: { albumId: album.id, trackId: ids.track, position: 1 },
    });
    ids.album = album.id;
  });

  after(async () => {
    await queue.close();
    await app.close();
  });

  it('studio video: yuklash (multipart) + muqova → qoralama; validatsiya; begona trek; IDOR', async () => {
    const big = 20 * 1024 * 1024;
    const videoUpload = await upload(artist, 'video', 'clip.mp4', 'video/mp4', big);
    const va = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: videoUpload } });
    expect(va).toMatchObject({
      kind: 'video_original',
      usage: 'video',
      bucket: 'zornavo-originals',
    });
    expect((va.metadata as { partCount: number }).partCount).toBe(3);
    expect((await queue.getJob(`validate-${videoUpload}`))?.data).toMatchObject({
      type: 'validate-upload',
      kind: 'video',
    });
    const thumbUpload = await upload(artist, 'thumbnail', 'thumb.jpg', 'image/jpeg');
    expect(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: thumbUpload } })).toMatchObject(
      { kind: 'image_original', usage: 'video_thumbnail' },
    );

    // Bitta manba: fayl YOKI YouTube
    const both = await http({
      method: 'POST',
      url: '/studio/videos',
      headers: artist.headers,
      payload: { title: 'X', uploadId: videoUpload, youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' },
    });
    expect([both.statusCode, both.json().code]).toEqual([400, 'VALIDATION_ERROR']);
    const badYt = await http({
      method: 'POST',
      url: '/studio/videos',
      headers: artist.headers,
      payload: { title: 'X', youtubeUrl: 'https://example.com/v' },
    });
    expect(badYt.statusCode).toBe(400);
    const foreign = await http({
      method: 'POST',
      url: '/studio/videos',
      headers: artist.headers,
      payload: { title: 'X', uploadId: videoUpload, trackId: ids.otherTrack },
    });
    expect(foreign.json().code).toBe('LINK_NOT_ALLOWED');
    // Boshqa foydalanuvchining yuklamasi
    const stolen = await http({
      method: 'POST',
      url: '/studio/videos',
      headers: stranger.headers,
      payload: { title: 'X', uploadId: videoUpload },
    });
    expect(stolen.json().code).toBe('UPLOAD_NOT_FOUND');

    const r = await http({
      method: 'POST',
      url: '/studio/videos',
      headers: artist.headers,
      payload: {
        title: 'Rasmiy klip',
        description: 'Tavsif',
        type: 'music_video',
        uploadId: videoUpload,
        thumbnailUploadId: thumbUpload,
        trackId: ids.track,
        albumId: ids.album,
      },
    });
    expect(r.statusCode).toBe(201);
    const v = r.json();
    expect(v).toMatchObject({
      title: 'Rasmiy klip',
      status: 'draft',
      source: 'upload',
      processing: 'pending',
      trackId: ids.track,
      trackTitle: 'Track clip-track',
      albumId: ids.album,
      albumTitle: 'Clip Album',
      artistId: ids.artist,
    });
    ids.video = v.id;
    expect(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: videoUpload } })).toMatchObject(
      { ownerEntityType: 'video', ownerEntityId: v.id },
    );

    // Ro'yxat; begona artist ko'rmaydi; leybl rejimi a'zoligisiz — 404
    expect(
      (await http({ method: 'GET', url: '/studio/videos', headers: artist.headers }))
        .json()
        .map((x: { id: string }) => x.id),
    ).toEqual([v.id]);
    expect(
      (await http({ method: 'GET', url: '/studio/videos', headers: stranger.headers })).json(),
    ).toEqual([]);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/videos?artistId=${ids.artist}`,
          headers: stranger.headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({ method: 'GET', url: '/studio/videos?mode=label', headers: artist.headers })
      ).json().code,
    ).toBe('NO_LABEL');
    expect(
      (await http({ method: 'GET', url: `/studio/videos/${v.id}`, headers: stranger.headers }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/videos/${v.id}`,
          headers: stranger.headers,
          payload: { title: 'Hack' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await http({ method: 'DELETE', url: `/studio/videos/${v.id}`, headers: stranger.headers }))
        .statusCode,
    ).toBe(404);
    expect((await http({ method: 'GET', url: '/studio/videos' })).statusCode).toBe(401);

    const p = await http({
      method: 'PATCH',
      url: `/studio/videos/${v.id}`,
      headers: artist.headers,
      payload: { title: 'Rasmiy klip (HD)', explicit: true },
    });
    expect(p.json()).toMatchObject({ title: 'Rasmiy klip (HD)', explicit: true });
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/videos/${v.id}`,
          headers: artist.headers,
          payload: { status: 'published' },
        })
      ).statusCode,
    ).toBe(400);
  });

  it("studio video: moderatsiyaga yuborish → transcode-video vazifasi; moderator tasdig'i; qayta tahrir yo'q", async () => {
    const s = await http({
      method: 'POST',
      url: `/studio/videos/${ids.video}/submit`,
      headers: artist.headers,
    });
    expect(s.statusCode).toBe(200);
    const body = s.json();
    expect(body.video.status).toBe('in_review');
    const item = await prisma.moderationItem.findUniqueOrThrow({
      where: { id: body.moderationItemId },
    });
    expect(item).toMatchObject({
      targetType: 'video',
      targetId: ids.video,
      artistId: ids.artist,
      status: 'pending',
    });
    const job = await queue.getJob(body.jobId);
    expect(job?.name).toBe('transcode-video');
    expect(job?.data).toMatchObject({ videoId: ids.video, moderationItemId: item.id });

    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/videos/${ids.video}`,
          headers: artist.headers,
          payload: { title: 'Y' },
        })
      ).json().code,
    ).toBe('VIDEO_NOT_EDITABLE');
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/videos/${ids.video}/submit`,
          headers: artist.headers,
        })
      ).json().code,
    ).toBe('VIDEO_NOT_EDITABLE');

    // Rad → studio izohni ko'radi → qayta yuborish → tasdiq
    expect(await decide('video', ids.video, 'reject', 'Sifat past')).toBe('rejected');
    const rejected = (
      await http({ method: 'GET', url: `/studio/videos/${ids.video}`, headers: artist.headers })
    ).json();
    expect(rejected).toMatchObject({ status: 'rejected', moderationNote: 'Sifat past' });
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/videos/${ids.video}/submit`,
          headers: artist.headers,
        })
      ).statusCode,
    ).toBe(200);
    // Fayl hali qayta ishlanmoqda: tasdiq qabul qilinadi, klip tayyor bo'lgach ochiladi (worker)
    expect(await decide('video', ids.video, 'approve')).toBe('scheduled');
    expect((await http({ method: 'GET', url: `/videos/${ids.video}` })).statusCode).toBe(404);
    const { originalAssetId } = await prisma.video.findUniqueOrThrow({ where: { id: ids.video } });
    await prisma.mediaAsset.update({ where: { id: originalAssetId! }, data: { status: 'ready' } });
    expect(await prisma.$transaction((tx) => afterVideoProcessed(tx, originalAssetId!))).toEqual([
      ids.video,
    ]);

    // Ishlov xatosi bilan video yuborilmaydi
    const up = await upload(artist, 'video', 'broken.mp4', 'video/mp4');
    const broken = (
      await http({
        method: 'POST',
        url: '/studio/videos',
        headers: artist.headers,
        payload: { title: 'Broken', uploadId: up },
      })
    ).json();
    await prisma.mediaAsset.update({
      where: { id: up },
      data: { status: 'failed', errorMessage: 'UNSUPPORTED_VIDEO_CODEC: kodek' },
    });
    expect(
      (
        await http({ method: 'GET', url: `/studio/videos/${broken.id}`, headers: artist.headers })
      ).json(),
    ).toMatchObject({ processing: 'failed', processingError: 'UNSUPPORTED_VIDEO_CODEC' });
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/videos/${broken.id}/submit`,
          headers: artist.headers,
        })
      ).json().code,
    ).toBe('VIDEO_PROCESSING_FAILED');
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/studio/videos/${broken.id}`,
          headers: artist.headers,
        })
      ).statusCode,
    ).toBe(204);

    // YouTube klip → yuborish → tasdiq
    const yt = (
      await http({
        method: 'POST',
        url: '/studio/videos',
        headers: artist.headers,
        payload: {
          title: 'Live',
          type: 'live',
          youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        },
      })
    ).json();
    expect(yt).toMatchObject({
      source: 'youtube',
      youtubeVideoId: 'dQw4w9WgXcQ',
      processing: 'ready',
      thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    });
    await http({ method: 'POST', url: `/studio/videos/${yt.id}/submit`, headers: artist.headers });
    await decide('video', yt.id, 'approve');
    ids.yt = yt.id;

    // Leybl videosi
    const lv = await http({
      method: 'POST',
      url: '/studio/videos',
      headers: labelOwner.headers,
      payload: {
        title: 'Label clip',
        labelId: ids.label,
        youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
      },
    });
    expect(lv.json()).toMatchObject({ labelId: ids.label, artistId: null });
    const labelArtist = await http({
      method: 'POST',
      url: '/studio/videos',
      headers: labelOwner.headers,
      payload: {
        title: 'Label clip',
        labelId: ids.label,
        artistId: ids.other,
        youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
      },
    });
    expect(labelArtist.json().code).toBe('LINK_NOT_ALLOWED');
    expect(
      (
        await http({ method: 'GET', url: '/studio/videos?mode=label', headers: labelOwner.headers })
      ).json(),
    ).toHaveLength(1);
  });

  it("tinglovchi: ro'yxat, sahifa, trek/artist videolari, ijro (HLS imzo / YouTube), ko'rish hisobi", async () => {
    const list = (await http({ method: 'GET', url: '/videos' })).json();
    expect(list.total).toBe(2);
    expect(list.items.map((x: { id: string }) => x.id).sort()).toEqual([ids.video, ids.yt].sort());
    const d = (await http({ method: 'GET', url: `/videos/${ids.video}` })).json();
    expect(d).toMatchObject({
      id: ids.video,
      title: 'Rasmiy klip (HD)',
      description: 'Tavsif',
      explicit: true,
      track: { id: ids.track },
      artists: [{ id: ids.artist }],
    });
    expect(d.more.map((x: { id: string }) => x.id)).toEqual([ids.yt]);

    // YouTube muqovasi: manzil bizning API; tinglovchi qurilmasi i.ytimg.com ga murojaat qilmaydi
    const thumbUrl: string = d.more[0].thumbnailUrl;
    expect(thumbUrl).toMatch(new RegExp(`/videos/${ids.yt}/thumbnail$`));
    const thumbs = app.get(YoutubeThumbnailService);
    const original = thumbs.fetchFn;
    const asked: [string, RequestInit | undefined][] = [];
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    thumbs.fetchFn = async (u, init) => {
      asked.push([String(u), init]);
      return new Response(jpeg);
    };
    try {
      for (let i = 0; i < 2; i++) {
        const t = await http({
          method: 'GET',
          url: `/videos/${ids.yt}/thumbnail`,
          headers: { 'user-agent': 'secret-agent' },
        });
        expect(t.statusCode).toBe(200);
        expect(t.headers['content-type']).toBe('image/jpeg');
        expect(t.headers['cache-control']).toBe('public, max-age=86400');
        expect(t.rawPayload.equals(jpeg)).toBe(true);
      }
      expect(asked).toHaveLength(1); // ikkinchisi keshdan
      expect(asked[0][0]).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
      expect(asked[0][1]).not.toHaveProperty('headers');
      // JPEG bo'lmagan javob uzatilmaydi
      await app.get<Redis>(REDIS).del('ytthumb:dQw4w9WgXcQ');
      thumbs.fetchFn = async () =>
        new Response('<html>', { headers: { 'content-type': 'image/jpeg' } });
      expect((await http({ method: 'GET', url: `/videos/${ids.yt}/thumbnail` })).statusCode).toBe(
        404,
      );
      // Yuklangan klipda YouTube muqovasi yo'q; noto'g'ri ID
      for (const v of [ids.video, 'x'])
        expect(
          (await http({ method: 'GET', url: `/videos/${v}/thumbnail` })).statusCode,
        ).toBeGreaterThanOrEqual(400);
    } finally {
      thumbs.fetchFn = original;
    }
    const bySlug = (await http({ method: 'GET', url: `/videos/${d.slug}` })).json();
    expect(bySlug.id).toBe(ids.video);
    expect((await http({ method: 'GET', url: '/videos/no-such-video' })).statusCode).toBe(404);
    expect(
      (await http({ method: 'GET', url: `/tracks/${ids.track}/videos` }))
        .json()
        .map((x: { id: string }) => x.id),
    ).toEqual([ids.video]);
    expect((await http({ method: 'GET', url: '/artists/clip-artist/videos' })).json()).toHaveLength(
      2,
    );
    // Qoralama/leybl (yuborilmagan) videolari ko'rinmaydi
    const draft = await prisma.video.findFirstOrThrow({ where: { title: 'Label clip' } });
    expect((await http({ method: 'GET', url: `/videos/${draft.id}` })).statusCode).toBe(404);
    // hideExplicit
    await prisma.user.update({ where: { id: listener.id }, data: { hideExplicit: true } });
    expect(
      (await http({ method: 'GET', url: '/videos', headers: listener.headers })).json().total,
    ).toBe(1);
    await prisma.user.update({ where: { id: listener.id }, data: { hideExplicit: false } });

    // Ijro — faqat kirganlarga; HLS manzili yo'q
    expect((await http({ method: 'GET', url: `/videos/${ids.video}/play` })).statusCode).toBe(401);
    expect(
      (
        await http({ method: 'GET', url: `/videos/${ids.video}/play`, headers: listener.headers })
      ).json().code,
    ).toBe('VIDEO_NOT_READY');
    const v = await prisma.video.findUniqueOrThrow({ where: { id: ids.video } });
    await prisma.mediaAsset.update({
      where: { id: v.originalAssetId! },
      data: {
        status: 'ready',
        metadata: { hlsMaster: `hls/v/${v.originalAssetId}/abc/master.m3u8` },
      },
    });
    await prisma.video.update({ where: { id: ids.video }, data: { durationMs: 200_000 } });
    const play = (
      await http({ method: 'GET', url: `/videos/${ids.video}/play`, headers: listener.headers })
    ).json();
    expect(play.kind).toBe('hls');
    const url = new URL(play.url);
    expect(url.pathname).toMatch(/\/hls\/v\/.+\/abc\/master\.m3u8$/);
    expect(url.searchParams.get('p')).toBe(`/hls/v/${v.originalAssetId}/abc/`);
    expect(url.searchParams.get('sig')).toBeTruthy();
    expect(play).toMatchObject({ adFree: true, backgroundPlay: true }); // all_free_mode (standart)
    const yt = (
      await http({ method: 'GET', url: `/videos/${ids.yt}/play`, headers: listener.headers })
    ).json();
    expect(yt).toMatchObject({
      kind: 'youtube',
      youtubeVideoId: 'dQw4w9WgXcQ',
      embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    });

    // Ko'rish: min_play_seconds (30) dan kam — hisoblanmaydi; soatiga bir marta
    expect(
      (
        await http({
          method: 'POST',
          url: `/videos/${ids.video}/views`,
          headers: listener.headers,
          payload: { watchedSec: 5 },
        })
      ).json(),
    ).toEqual({ counted: false });
    expect(
      (
        await http({
          method: 'POST',
          url: `/videos/${ids.video}/views`,
          headers: listener.headers,
          payload: { watchedSec: 31 },
        })
      ).json(),
    ).toEqual({ counted: true });
    expect(
      (
        await http({
          method: 'POST',
          url: `/videos/${ids.video}/views`,
          headers: listener.headers,
          payload: { watchedSec: 90 },
        })
      ).json(),
    ).toEqual({ counted: false });
    expect(
      (
        await http({
          method: 'POST',
          url: `/videos/${ids.video}/views`,
          headers: premium.headers,
          payload: { watchedSec: 40 },
        })
      ).json(),
    ).toEqual({ counted: true });
    expect(
      (
        await http({
          method: 'POST',
          url: `/videos/${ids.video}/views`,
          payload: { watchedSec: 40 },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await http({
          method: 'POST',
          url: `/videos/${ids.video}/views`,
          headers: listener.headers,
          payload: { watchedSec: -1 },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      Number((await prisma.video.findUniqueOrThrow({ where: { id: ids.video } })).viewCount),
    ).toBe(2);
  });

  it('bosh sahifa: "Kliplar" bo\'limi VideoSummary qaytaradi', async () => {
    await prisma.homeLayoutSection.create({
      data: {
        type: 'videos',
        titleI18n: { 'uz-Latn': 'Kliplar' },
        position: 1,
        config: { limit: 10 },
      },
    });
    await flushRedis();
    const home = (await http({ method: 'GET', url: '/home' })).json();
    const sec = home.sections.find((x: { type: string }) => x.type === 'videos');
    expect(sec.items.map((i: { kind: string }) => i.kind)).toEqual(['video', 'video']);
    expect(sec.items[0].video).toMatchObject({
      id: expect.any(String),
      title: expect.any(String),
      source: expect.any(String),
    });
  });

  it('studio rington: trekdan kesma (≤30 s), chegaralar, IDOR, yuborish, moderator qarori', async () => {
    const tracks = (
      await http({ method: 'GET', url: '/studio/ringtones/source-tracks', headers: artist.headers })
    ).json();
    expect(tracks).toEqual([
      expect.objectContaining({ id: ids.track, durationMs: 120_000, albumTitle: 'Clip Album' }),
    ]);
    const long = await http({
      method: 'POST',
      url: '/studio/ringtones',
      headers: artist.headers,
      payload: { title: 'R', trackId: ids.track, startMs: 0, durationMs: 31_000 },
    });
    expect(long.statusCode).toBe(400);
    const out = await http({
      method: 'POST',
      url: '/studio/ringtones',
      headers: artist.headers,
      payload: { title: 'R', trackId: ids.track, startMs: 100_000, durationMs: 30_000 },
    });
    expect(out.json().code).toBe('RINGTONE_OUT_OF_RANGE');
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/ringtones',
          headers: stranger.headers,
          payload: { title: 'R', trackId: ids.track },
        })
      ).statusCode,
    ).toBe(404);

    const r = await http({
      method: 'POST',
      url: '/studio/ringtones',
      headers: artist.headers,
      payload: { title: 'Naqarot', trackId: ids.track, startMs: 45_000, durationMs: 25_000 },
    });
    expect(r.statusCode).toBe(201);
    const rt = r.json();
    expect(rt).toMatchObject({
      status: 'draft',
      source: 'track',
      trackId: ids.track,
      artistId: ids.artist,
      startMs: 45_000,
      durationMs: 25_000,
      processing: 'processing',
      formats: [],
    });
    ids.ringtone = rt.id;
    const jobs = await queue.getJobs(['waiting', 'delayed', 'prioritized']);
    expect(jobs.some((j) => j.name === 'generate-ringtone' && j.data.ringtoneId === rt.id)).toBe(
      true,
    );

    expect(
      (await http({ method: 'GET', url: `/studio/ringtones/${rt.id}`, headers: stranger.headers }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/ringtones/${rt.id}`,
          headers: stranger.headers,
          payload: { title: 'x' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await http({ method: 'GET', url: '/studio/ringtones', headers: stranger.headers })).json(),
    ).toEqual([]);
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/ringtones/${rt.id}/submit`,
          headers: artist.headers,
        })
      ).json().code,
    ).toBe('RINGTONE_NOT_READY');

    await fakeRingtoneFiles(rt.id);
    const ready = (
      await http({ method: 'GET', url: `/studio/ringtones/${rt.id}`, headers: artist.headers })
    ).json();
    expect(ready).toMatchObject({ processing: 'ready', formats: ['m4r', 'mp3', 'ogg'] });
    expect(ready.previewUrl).toContain('/ringtones/');

    // Kesmani o'zgartirish: eski fayllar o'chadi, qayta kesish navbatga
    const upd = (
      await http({
        method: 'PATCH',
        url: `/studio/ringtones/${rt.id}`,
        headers: artist.headers,
        payload: { startMs: 40_000 },
      })
    ).json();
    expect(upd).toMatchObject({ startMs: 40_000, formats: [], processing: 'processing' });
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/ringtones/${rt.id}`,
          headers: artist.headers,
          payload: { startMs: 100_000 },
        })
      ).json().code,
    ).toBe('RINGTONE_OUT_OF_RANGE');
    await fakeRingtoneFiles(rt.id);

    const s = await http({
      method: 'POST',
      url: `/studio/ringtones/${rt.id}/submit`,
      headers: artist.headers,
    });
    expect(s.statusCode).toBe(200);
    expect(s.json().ringtone.status).toBe('in_review');
    expect(
      await prisma.moderationItem.findUniqueOrThrow({ where: { id: s.json().moderationItemId } }),
    ).toMatchObject({ targetType: 'ringtone', artistId: ids.artist });
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/ringtones/${rt.id}`,
          headers: artist.headers,
          payload: { title: 'x' },
        })
      ).json().code,
    ).toBe('RINGTONE_NOT_EDITABLE');
    expect(await decide('ringtone', rt.id, 'request_changes', 'Boshqa qism')).toBe('draft');
    expect(
      (
        await http({ method: 'GET', url: `/studio/ringtones/${rt.id}`, headers: artist.headers })
      ).json(),
    ).toMatchObject({ status: 'draft', moderationNote: 'Boshqa qism' });
    await http({
      method: 'POST',
      url: `/studio/ringtones/${rt.id}/submit`,
      headers: artist.headers,
    });
    expect(await decide('ringtone', rt.id, 'approve')).toBe('published');
  });

  it('studio rington: alohida yuklangan audio', async () => {
    const up = await upload(artist, 'ringtone', 'ring.mp3', 'audio/mpeg');
    expect(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: up } })).toMatchObject({
      kind: 'audio_original',
      usage: 'ringtone',
      bucket: 'zornavo-originals',
    });
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/ringtones',
          headers: artist.headers,
          payload: { title: 'X', uploadId: up, trackId: ids.track },
        })
      ).statusCode,
    ).toBe(400);
    const r = (
      await http({
        method: 'POST',
        url: '/studio/ringtones',
        headers: artist.headers,
        payload: { title: 'Yuklangan', uploadId: up, durationMs: 20_000 },
      })
    ).json();
    expect(r).toMatchObject({
      source: 'upload',
      artistId: ids.artist,
      trackId: null,
      status: 'draft',
    });
    expect(
      (await http({ method: 'GET', url: '/studio/ringtones', headers: artist.headers })).json(),
    ).toHaveLength(2);
    await fakeRingtoneFiles(r.id);
    await http({
      method: 'POST',
      url: `/studio/ringtones/${r.id}/submit`,
      headers: artist.headers,
    });
    await decide('ringtone', r.id, 'approve');
    ids.ringtone2 = r.id;
  });

  it("tinglovchi rington: ro'yxat, limit (sozlama), Premium cheksiz, formatlar", async () => {
    const list = (await http({ method: 'GET', url: `/tracks/${ids.track}/ringtones` })).json();
    expect(list).toEqual([
      expect.objectContaining({
        id: ids.ringtone,
        title: 'Naqarot',
        durationSec: 25,
        formats: ['m4r', 'mp3', 'ogg'],
        artist: expect.objectContaining({ id: ids.artist }),
      }),
    ]);
    expect(
      (await http({ method: 'GET', url: '/artists/clip-artist/ringtones' })).json(),
    ).toHaveLength(2);

    // "Hamma bepul" — cheksiz
    expect(
      (await http({ method: 'GET', url: '/me/ringtones/quota', headers: listener.headers })).json(),
    ).toMatchObject({ unlimited: true, limit: null });
    await setSetting(app, 'all_free_mode', false);
    await setSetting(app, 'ringtone_free_downloads', 1);
    await flushRedis();
    expect(
      (await http({ method: 'GET', url: '/me/ringtones/quota', headers: listener.headers })).json(),
    ).toEqual({ unlimited: false, limit: 1, used: 0, remaining: 1, periodDays: 30 });

    expect(
      (
        await http({
          method: 'POST',
          url: `/ringtones/${ids.ringtone}/download`,
          payload: { format: 'mp3' },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await http({
          method: 'POST',
          url: `/ringtones/${ids.ringtone}/download`,
          headers: listener.headers,
          payload: { format: 'wav' },
        })
      ).statusCode,
    ).toBe(400);
    const dl = await http({
      method: 'POST',
      url: `/ringtones/${ids.ringtone}/download`,
      headers: listener.headers,
      payload: { format: 'm4r' },
    });
    expect(dl.statusCode).toBe(200);
    expect(dl.json()).toMatchObject({
      format: 'm4r',
      mimeType: 'audio/mp4',
      fileName: 'Naqarot.m4r',
      quota: { used: 1, remaining: 0 },
    });
    expect(new URL(dl.json().url).pathname).toMatch(/ringtones\/.+\/ringtone\.m4r$/);
    // Xuddi shu ringtonni boshqa formatda — limit kamaymaydi
    expect(
      (
        await http({
          method: 'POST',
          url: `/ringtones/${ids.ringtone}/download`,
          headers: listener.headers,
          payload: { format: 'mp3' },
        })
      ).statusCode,
    ).toBe(200);
    const denied = await http({
      method: 'POST',
      url: `/ringtones/${ids.ringtone2}/download`,
      headers: listener.headers,
      payload: { format: 'mp3' },
    });
    expect([denied.statusCode, denied.json().code]).toEqual([403, 'RINGTONE_QUOTA_EXCEEDED']);
    expect(
      (await prisma.ringtone.findUniqueOrThrow({ where: { id: ids.ringtone } })).downloadCount,
    ).toBe(1);

    // Premium — cheksiz
    for (const id of [ids.ringtone, ids.ringtone2]) {
      expect(
        (
          await http({
            method: 'POST',
            url: `/ringtones/${id}/download`,
            headers: premium.headers,
            payload: { format: 'ogg' },
          })
        ).json().quota,
      ).toMatchObject({ unlimited: true, remaining: null });
    }
    // Fayli yo'q format
    await prisma.mediaAsset.updateMany({
      where: { ownerEntityId: ids.ringtone2, container: 'ogg' },
      data: { status: 'deleted', deletedAt: new Date() },
    });
    expect(
      (
        await http({
          method: 'POST',
          url: `/ringtones/${ids.ringtone2}/download`,
          headers: premium.headers,
          payload: { format: 'ogg' },
        })
      ).json().code,
    ).toBe('RINGTONE_NOT_READY');
    // E'lon qilinmagan rington
    expect(
      (
        await http({
          method: 'POST',
          url: `/ringtones/${randomUUID()}/download`,
          headers: premium.headers,
          payload: { format: 'mp3' },
        })
      ).statusCode,
    ).toBe(404);
    await setSetting(app, 'all_free_mode', true);
  });
});
