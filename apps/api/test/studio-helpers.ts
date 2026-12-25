import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { expect } from 'expect';
import { PrismaService } from '../src/prisma/prisma.service';
import { StudioStorageService } from '../src/studio/common/studio-storage.service';
import { flushRedis, lastOtp, type Inject } from './utils';

export const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const ipFor = (phone: string) => `10.88.${Number(phone.slice(-4, -2))}.${Number(phone.slice(-2))}`;

/** S3 o'rniga xotiradagi soxta storage: yuklash havolalari ishlaydi, `put` bilan obyekt "yuklanadi". */
export function fakeStorage(app: NestFastifyApplication) {
  const objects = new Map<string, number>();
  const multipart = new Map<string, { bucket: string; key: string }>();
  const s = app.get(StudioStorageService);
  s.presignPut = async (bucket, key) => `https://s3.test/${bucket}/${key}?sig=put`;
  s.presignPart = async (bucket, key, uploadId, n) =>
    `https://s3.test/${bucket}/${key}?uploadId=${uploadId}&partNumber=${n}`;
  s.presignGet = async (bucket, key) => `https://s3.test/${bucket}/${key}?sig=get`;
  s.createMultipart = async (bucket, key) => {
    const id = `mpu-${multipart.size + 1}`;
    multipart.set(id, { bucket, key });
    return id;
  };
  s.completeMultipart = async (bucket, key, uploadId, parts) => {
    if (!multipart.has(uploadId) || !parts.length) throw new Error('bad multipart');
    objects.set(`${bucket}/${key}`, Number(objects.get(`${bucket}/${key}:parts`) ?? 0));
  };
  s.abortMultipart = async (_b, _k, uploadId) => void multipart.delete(uploadId);
  s.head = async (bucket, key) =>
    objects.has(`${bucket}/${key}`) ? { size: objects.get(`${bucket}/${key}`)! } : null;
  return {
    put: (bucket: string, key: string, size: number) => objects.set(`${bucket}/${key}`, size),
    putParts: (bucket: string, key: string, size: number) =>
      objects.set(`${bucket}/${key}:parts`, size),
  };
}

export type FakeStorage = ReturnType<typeof fakeStorage>;

export async function phoneLogin(
  app: NestFastifyApplication,
  http: Inject,
  phone: string,
): Promise<{ userId: string; at: string; rt: string }> {
  await flushRedis();
  const remoteAddress = ipFor(phone);
  const r = await http({
    method: 'POST',
    url: '/auth/phone/request',
    payload: { phone },
    remoteAddress,
  });
  expect(r.statusCode).toBe(200);
  const v = await http({
    method: 'POST',
    url: '/auth/phone/verify',
    payload: { phone, code: lastOtp(app, phone) },
    remoteAddress,
  });
  expect(v.statusCode).toBe(200);
  const body = v.json();
  return { userId: body.user.id, at: body.tokens.accessToken, rt: body.tokens.refreshToken };
}

export async function smsStepUp(
  app: NestFastifyApplication,
  http: Inject,
  phone: string,
  at: string,
) {
  await flushRedis();
  const remoteAddress = ipFor(phone);
  expect(
    (await http({ method: 'POST', url: '/auth/step-up/sms', headers: bearer(at), remoteAddress }))
      .statusCode,
  ).toBe(200);
  const r = await http({
    method: 'POST',
    url: '/auth/step-up',
    headers: bearer(at),
    payload: { method: 'sms', code: lastOtp(app, phone) },
    remoteAddress,
  });
  expect(r.statusCode).toBe(200);
}

/** Fayl yuklash: presign → (soxta) PUT → complete. */
export async function upload(
  app: NestFastifyApplication,
  http: Inject,
  storage: FakeStorage,
  at: string,
  kind: 'audio' | 'cover' | 'avatar' | 'banner' | 'document' | 'lyrics',
  opts: { fileName?: string; contentType?: string; size?: number } = {},
): Promise<string> {
  const defaults = {
    audio: ['track.wav', 'audio/wav'],
    cover: ['cover.jpg', 'image/jpeg'],
    avatar: ['a.png', 'image/png'],
    banner: ['b.png', 'image/png'],
    document: ['passport.pdf', 'application/pdf'],
    lyrics: ['l.lrc', 'text/plain'],
  } as const;
  const [fileName, contentType] = [
    opts.fileName ?? defaults[kind][0],
    opts.contentType ?? defaults[kind][1],
  ];
  const size = opts.size ?? 2048;
  const r = await http({
    method: 'POST',
    url: '/studio/uploads',
    headers: bearer(at),
    payload: { kind, fileName, contentType, size },
  });
  expect(r.statusCode).toBe(201);
  const ticket = r.json();
  const asset = await app
    .get(PrismaService)
    .mediaAsset.findUniqueOrThrow({ where: { id: ticket.uploadId } });
  let payload: unknown = {};
  if (ticket.mode === 'multipart') {
    storage.putParts(asset.bucket, asset.storageKey, size);
    payload = {
      parts: ticket.parts.map((p: { partNumber: number }) => ({
        partNumber: p.partNumber,
        etag: `"etag-${p.partNumber}"`,
      })),
    };
  } else storage.put(asset.bucket, asset.storageKey, size);
  const c = await http({
    method: 'POST',
    url: `/studio/uploads/${ticket.uploadId}/complete`,
    headers: bearer(at),
    payload,
  });
  expect(c.statusCode).toBe(200);
  return ticket.uploadId;
}
