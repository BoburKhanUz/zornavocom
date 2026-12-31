import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { Errors } from '../common/errors/app-exception';
import { REDIS } from '../redis/redis.module';

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const MAX_BYTES = 512 * 1024;
const TTL_SEC = 24 * 3600;
/** Muqova topilmasa/YouTube javob bermasa qayta-qayta so'ramaslik uchun qisqa "yo'q" belgisi. */
const MISS_TTL_SEC = 5 * 60;
const key = (id: string) => `ytthumb:${id}`;

/**
 * YouTube muqovasi bizning server orqali: tinglovchi brauzeri/ilovasi faqat ro'yxatni ko'rgani uchun Google'ga murojaat
 * qilmasin (IP va qurilma ma'lumoti uzatilmaydi). Manzil qat'iy — faqat `i.ytimg.com` va tekshirilgan 11 belgili ID;
 * tinglovchi sarlavhalari yuborilmaydi, yo'naltirishga ergashilmaydi.
 */
@Injectable()
export class YoutubeThumbnailService {
  private readonly logger = new Logger(YoutubeThumbnailService.name);
  /** Testda almashtiriladi. */
  fetchFn: typeof fetch = (...args) => fetch(...args);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async get(youtubeId: string): Promise<Buffer> {
    if (!YOUTUBE_ID_RE.test(youtubeId)) throw Errors.notFound();
    const cached = await this.redis.getBuffer(key(youtubeId));
    if (cached) {
      if (!cached.length) throw Errors.notFound();
      return cached;
    }
    const image = await this.load(youtubeId);
    await this.redis.set(
      key(youtubeId),
      image ?? Buffer.alloc(0),
      'EX',
      image ? TTL_SEC : MISS_TTL_SEC,
    );
    if (!image) throw Errors.notFound();
    return image;
  }

  private async load(id: string): Promise<Buffer | null> {
    try {
      const res = await this.fetchFn(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`, {
        redirect: 'error',
        signal: AbortSignal.timeout(5_000),
      });
      const declared = Number(res.headers.get('content-length') ?? 0);
      if (!res.ok || declared > MAX_BYTES) {
        await res.body?.cancel();
        return null;
      }
      const body = Buffer.from(await res.arrayBuffer());
      // Tur sarlavhadan emas, mazmundan: JPEG boshlanishi (FF D8 FF)
      const jpeg = body.length > 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
      return jpeg && body.length <= MAX_BYTES ? body : null;
    } catch (e) {
      this.logger.warn(`YouTube muqovasi olinmadi (${id}): ${(e as Error).message}`);
      return null;
    }
  }
}
