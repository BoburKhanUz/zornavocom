/**
 * Huquqiy hujjatlarni `docs/legal/*.md` dan yuklash (idempotent):
 *  - ommaviy hujjatlar (oferta, maxfiylik, cookie, mualliflik huquqi, hamjamiyat, reklama) va studio shartnomalari
 *    (artist/leybl) → `contract_templates` + 1-versiya (`contract_versions` qoralama → matnlar `sha256` bilan →
 *    published). Shablonda allaqachon chop etilgan versiya bo'lsa — tegilmaydi (keyingi versiyalar faqat admin
 *    panel orqali, 13²-modda bo'yicha 30 kunlik ogohlantirish bilan);
 *  - ommaviy hujjatlar admin "statik sahifalar"iga (`cms_pages`) ham — faqat sahifa yo'q bo'lsa (admin tahriri
 *    ustidan yozilmaydi). Ommaviy API versiyalangan shablonni afzal ko'radi, sahifa — zaxira.
 * Tillar: `*.uz.md` → uz-Latn, `*.ru.md` → ru. uz-Cyrl (transliteratsiya) va en (ogohlantirish bilan ru/uz)
 * API darajasida beriladi.
 *
 *   pnpm --filter @zornavo/api prisma:seed-legal [docs/legal katalogi]
 *   (LEGAL_DOCS_DIR muhit o'zgaruvchisi ham qabul qilinadi; `prisma/seed.ts` ham chaqiradi.)
 */
import { PrismaClient, type ContractAudience } from '@prisma/client';
import { LEGAL_AGREEMENTS, LEGAL_DOCUMENTS } from '@zornavo/shared';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

type Titles = Record<'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en', string>;
const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const HTML_TAG = /<\s*\/?\s*[a-z!?][^>]*>/i;

const TITLES: Record<string, Titles> = {
  terms_of_use: {
    'uz-Latn': 'Foydalanish shartlari',
    'uz-Cyrl': 'Фойдаланиш шартлари',
    ru: 'Пользовательское соглашение',
    en: 'Terms of use',
  },
  privacy_policy: {
    'uz-Latn': 'Maxfiylik siyosati',
    'uz-Cyrl': 'Махфийлик сиёсати',
    ru: 'Политика конфиденциальности',
    en: 'Privacy policy',
  },
  cookie_policy: {
    'uz-Latn': 'Cookie siyosati',
    'uz-Cyrl': 'Cookie сиёсати',
    ru: 'Политика cookie',
    en: 'Cookie policy',
  },
  copyright_policy: {
    'uz-Latn': 'Mualliflik huquqi siyosati',
    'uz-Cyrl': 'Муаллифлик ҳуқуқи сиёсати',
    ru: 'Политика в отношении авторских прав',
    en: 'Copyright policy',
  },
  community_guidelines: {
    'uz-Latn': 'Hamjamiyat qoidalari',
    'uz-Cyrl': 'Ҳамжамият қоидалари',
    ru: 'Правила сообщества',
    en: 'Community guidelines',
  },
  advertising_policy: {
    'uz-Latn': 'Reklama siyosati',
    'uz-Cyrl': 'Реклама сиёсати',
    ru: 'Рекламная политика',
    en: 'Advertising policy',
  },
  artist_distribution: {
    'uz-Latn': "San'atkor bilan tarqatish shartnomasi",
    'uz-Cyrl': 'Санъаткор билан тарқатиш шартномаси',
    ru: 'Договор дистрибуции с артистом',
    en: 'Artist distribution agreement',
  },
  label_distribution: {
    'uz-Latn': 'Leybl bilan tarqatish shartnomasi',
    'uz-Cyrl': 'Лейбл билан тарқатиш шартномаси',
    ru: 'Договор дистрибуции с лейблом',
    en: 'Label distribution agreement',
  },
};

export function defaultLegalDir(): string {
  return process.env.LEGAL_DOCS_DIR
    ? resolve(process.env.LEGAL_DOCS_DIR)
    : resolve(__dirname, '../../../docs/legal');
}

function readTexts(dir: string, file: string): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const [suffix, locale] of [
    ['uz', 'uz-Latn'],
    ['ru', 'ru'],
  ] as const) {
    const p = join(dir, `${file}.${suffix}.md`);
    if (!existsSync(p)) continue;
    const body = readFileSync(p, 'utf8').replace(/\r\n/g, '\n').trim() + '\n';
    if (HTML_TAG.test(body)) throw new Error(`${p}: xom HTML teglar taqiqlangan (faqat Markdown)`);
    texts[locale] = body;
  }
  return texts;
}

export interface SeedLegalResult {
  templates: number;
  versionsCreated: string[];
  pagesCreated: string[];
  skipped: string[];
}

export async function seedLegal(
  prisma: PrismaClient,
  dir = defaultLegalDir(),
  now = new Date(),
): Promise<SeedLegalResult> {
  const result: SeedLegalResult = {
    templates: 0,
    versionsCreated: [],
    pagesCreated: [],
    skipped: [],
  };
  if (!existsSync(dir)) {
    console.warn(`seed-legal: ${dir} topilmadi — o'tkazib yuborildi`);
    return result;
  }
  const items: {
    code: string;
    file: string;
    audience: ContractAudience;
    requiresSignature: boolean;
    slug?: string;
  }[] = [
    ...LEGAL_DOCUMENTS.map((d) => ({
      code: d.code,
      file: d.file,
      audience: d.audience as ContractAudience,
      requiresSignature: false,
      slug: d.slug,
    })),
    ...LEGAL_AGREEMENTS.map((a) => ({
      code: a.code,
      file: a.file,
      audience: a.audience as ContractAudience,
      requiresSignature: true,
    })),
  ];
  for (const it of items) {
    const texts = readTexts(dir, it.file);
    if (!texts['uz-Latn']) {
      result.skipped.push(`${it.code}: ${it.file}.uz.md yo'q`);
      continue;
    }
    const titles = TITLES[it.code]!;
    const tpl = await prisma.contractTemplate.upsert({
      where: { code: it.code },
      create: {
        code: it.code,
        audience: it.audience,
        titleI18n: titles,
        requiresSignature: it.requiresSignature,
      },
      update: {},
    });
    result.templates++;
    const published = await prisma.contractVersion.count({
      where: { templateId: tpl.id, status: { not: 'draft' } },
    });
    if (published) {
      result.skipped.push(`${it.code}: chop etilgan versiya bor`);
    } else {
      await prisma.$transaction(async (tx) => {
        const max =
          (
            await tx.contractVersion.aggregate({
              where: { templateId: tpl.id },
              _max: { version: true },
            })
          )._max.version ?? 0;
        const v = await tx.contractVersion.create({
          data: {
            templateId: tpl.id,
            version: max + 1,
            status: 'draft',
            changelog:
              'docs/legal dan dastlabki versiya (NAMUNA — yurist tekshiruvi talab qilinadi)',
            requiresResign: true,
          },
        });
        // Matnlar faqat qoralamaga yoziladi (DB trigger), keyin chop etiladi (birinchi versiya — darhol kuchga kiradi).
        await tx.contractVersionText.createMany({
          data: Object.entries(texts).map(([locale, body]) => ({
            versionId: v.id,
            locale,
            body,
            sha256: sha256(body),
          })),
        });
        await tx.contractVersion.update({
          where: { id: v.id },
          data: { status: 'published', publishedAt: now, effectiveAt: now },
        });
      });
      result.versionsCreated.push(it.code);
    }
    if (
      it.slug &&
      !(await prisma.cmsPage.findUnique({ where: { slug: it.slug }, select: { id: true } }))
    ) {
      await prisma.cmsPage.create({
        data: {
          slug: it.slug,
          status: 'published',
          publishedAt: now,
          contents: {
            create: Object.entries(texts).map(([locale, body]) => ({
              locale,
              title: titles[locale as keyof Titles],
              body,
            })),
          },
        },
      });
      result.pagesCreated.push(it.slug);
    }
  }
  return result;
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedLegal(prisma, process.argv[2] ? resolve(process.argv[2]) : undefined)
    // eslint-disable-next-line no-console -- CLI natijasi
    .then((r) => console.log(`seed-legal: ${JSON.stringify(r)}`))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
