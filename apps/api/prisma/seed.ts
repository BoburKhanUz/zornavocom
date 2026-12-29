/* eslint-disable no-console */
/**
 * Boshlang'ich ma'lumotlar (idempotent — qayta ishga tushirsa ham xavfsiz):
 * janrlar, kayfiyatlar, sozlamalar, ruxsatlar va admin rollari, tariflar, shartnoma shablonlari,
 * moderatsiya sabablari, super admin (env'dan) va dev uchun demo katalog (design/sado-template/data.js asosida).
 */
import { PrismaClient, type Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import {
  ADMIN_PERMISSIONS,
  BUILTIN_ADMIN_ROLES,
  DEFAULT_ROLE_PERMISSIONS,
  type AdminPermission,
  type BuiltinAdminRole,
  type RejectionReason,
} from '@zornavo/shared';
import { SETTINGS } from '../src/settings/settings.registry';
import { seedLegal } from './seed-legal';

const prisma = new PrismaClient();

const i18n = (uzLatn: string, uzCyrl: string, ru: string, en: string) => ({
  'uz-Latn': uzLatn,
  'uz-Cyrl': uzCyrl,
  ru,
  en,
});

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ʻʼ'‘’`]/g, '')
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-');
}

const GENRES: [string, ReturnType<typeof i18n>, string][] = [
  [
    'milliy-pop',
    i18n('Milliy pop', 'Миллий поп', 'Национальный поп', 'Uzbek Pop'),
    'linear-gradient(135deg, #eab308 0%, #c2410c 100%)',
  ],
  [
    'estrada',
    i18n('Estrada', 'Эстрада', 'Эстрада', 'Estrada'),
    'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
  ],
  [
    'maqom',
    i18n('Maqom', 'Мақом', 'Макам', 'Maqam'),
    'linear-gradient(135deg, #10b981 0%, #0d9488 100%)',
  ],
  [
    'xalq',
    i18n('Xalq musiqasi', 'Халқ мусиқаси', 'Народная музыка', 'Folk'),
    'linear-gradient(135deg, #a16207 0%, #713f12 100%)',
  ],
  [
    'hip-hop',
    i18n('Hip-hop', 'Хип-хоп', 'Хип-хоп', 'Hip-Hop'),
    'linear-gradient(135deg, #475569 0%, #1e293b 100%)',
  ],
  [
    'raqsbop',
    i18n('Raqsbop', 'Рақсбоп', 'Танцевальная', 'Dance'),
    'linear-gradient(135deg, #ec4899 0%, #f43f5e 100%)',
  ],
  [
    'retro',
    i18n('Retro xitlar', 'Ретро хитлар', 'Ретро хиты', 'Retro Hits'),
    'linear-gradient(135deg, #3b82f6 0%, #4f46e5 100%)',
  ],
  [
    'jazz-blues',
    i18n('Jazz va blyuz', 'Жаз ва блюз', 'Джаз и блюз', 'Jazz & Blues'),
    'linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)',
  ],
  [
    'toy-bop',
    i18n('Toʻybop', 'Тўйбоп', 'Свадебные', 'Wedding'),
    'linear-gradient(135deg, #ef4444 0%, #ea580c 100%)',
  ],
  [
    'sokin',
    i18n('Sokin taronalar', 'Сокин тароналар', 'Спокойная музыка', 'Chill'),
    'linear-gradient(135deg, #14b8a6 0%, #06b6d4 100%)',
  ],
  ['rock', i18n('Rok', 'Рок', 'Рок', 'Rock'), 'linear-gradient(135deg, #374151 0%, #111827 100%)'],
  ['rnb', i18n('R&B', 'R&B', 'R&B', 'R&B'), 'linear-gradient(135deg, #7c3aed 0%, #312e81 100%)'],
  [
    'elektron',
    i18n('Elektron', 'Электрон', 'Электронная', 'Electronic'),
    'linear-gradient(135deg, #06b6d4 0%, #0891b2 100%)',
  ],
  [
    'klassik',
    i18n('Klassik', 'Классик', 'Классика', 'Classical'),
    'linear-gradient(135deg, #ca8a04 0%, #a16207 100%)',
  ],
  [
    'bolalar',
    i18n('Bolalar uchun', 'Болалар учун', 'Детская', 'Kids'),
    'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)',
  ],
];

const MOODS: [string, ReturnType<typeof i18n>][] = [
  ['ertalabki', i18n('Ertalabki kayfiyat', 'Эрталабки кайфият', 'Утреннее настроение', 'Morning')],
  ['tungi-sayr', i18n('Tungi sayr', 'Тунги сайр', 'Ночная прогулка', 'Night Drive')],
  ['sport', i18n('Sport zal', 'Спорт зал', 'Спортзал', 'Workout')],
  ['romantik', i18n('Romantik', 'Романтик', 'Романтика', 'Romantic')],
  ['meditatsiya', i18n('Meditatsiya', 'Медитация', 'Медитация', 'Meditation')],
  ['bayram', i18n('Bayram', 'Байрам', 'Праздник', 'Celebration')],
  ['gamgin', i18n('Gʻamgin', 'Ғамгин', 'Грустное', 'Sad')],
];

/** [kod, guruh, tavsif]. Kodlar — @zornavo/shared ADMIN_PERMISSIONS (quyida to'liqligi tekshiriladi). */
const PERMISSIONS: [AdminPermission, string, string][] = [
  ['dashboard.view', 'dashboard', 'Dashboard'],
  ['analytics.view', 'dashboard', 'Analitika (DAU/MAU, retention, voronka)'],
  ['moderation.review', 'moderation', 'Moderatsiya navbati'],
  ['moderation.takedown', 'moderation', 'Kontentni olib tashlash'],
  ['catalog.read', 'catalog', "Katalogni ko'rish"],
  ['catalog.write', 'catalog', 'Katalogni tahrirlash'],
  ['catalog.merge', 'catalog', 'Dublikatlarni birlashtirish'],
  ['catalog.import', 'catalog', 'Ommaviy import'],
  ['editorial.manage', 'cms', 'Bosh sahifa, muharrir pleylistlari, premyeralar, bannerlar'],
  ['cms.manage', 'cms', 'Sahifalar va tarjimalar'],
  ['users.read', 'users', "Foydalanuvchilarni ko'rish"],
  ['users.block', 'users', 'Bloklash va sessiyalarni bekor qilish'],
  ['users.roles', 'users', 'Foydalanuvchilarga platforma rollarini berish'],
  ['users.impersonate', 'users', "Foydalanuvchi nomidan ko'rish"],
  ['support.manage', 'support', 'Murojaatlar'],
  ['privacy.manage', 'support', "Shaxsiy ma'lumotlar so'rovlari (eksport/o'chirish)"],
  ['partners.manage', 'partners', "San'atkor/leybl arizalari, verifikatsiya va da'volar"],
  ['contracts.manage', 'partners', 'Shartnomalar'],
  ['fraud.review', 'trust', 'Firibgarlik signallarini tekshirish'],
  ['copyright.manage', 'trust', 'Mualliflik huquqi shikoyatlari'],
  ['plans.manage', 'billing', 'Tariflar va promo-kodlar'],
  ['billing.read', 'billing', "To'lovlarni ko'rish"],
  ['billing.refund', 'billing', 'Qaytarish'],
  ['royalty.read', 'royalty', "Royalti hisobotlarini ko'rish"],
  ['royalty.calculate', 'royalty', 'Royalti hisoblash'],
  ['royalty.approve', 'royalty', 'Royalti tasdiqlash'],
  ['payouts.execute', 'royalty', "To'lovlarni amalga oshirish"],
  ['ads.manage', 'ads', 'Reklama kampaniyalari'],
  ['notifications.send', 'notifications', 'Push/email yuborish'],
  ['settings.manage', 'system', 'Sozlamalar'],
  ['ops.view', 'system', "Tizim holatini ko'rish"],
  ['ops.manage', 'system', 'Tizimni boshqarish (navbatlar, texnik rejim)'],
  ['flags.manage', 'system', 'Funksiya bayroqlari'],
  ['admins.manage', 'security', 'Admin hisoblari'],
  ['roles.manage', 'security', 'Admin rollari va ruxsatlar matritsasi'],
  ['security.manage', 'security', "Xavfsizlik: to'rt ko'z tasdiqlari, IP ro'yxati, kirishlar"],
  ['audit.read', 'security', 'Audit jurnali'],
  [
    'integrations.manage',
    'security',
    "Integratsiya kalitlari seyfi (SMS, to'lov, OAuth, SMTP...) — faqat super admin",
  ],
];

/** Tizim rollari nomlari; ruxsatlari — @zornavo/shared DEFAULT_ROLE_PERMISSIONS. */
const ADMIN_ROLE_NAMES: Record<BuiltinAdminRole, string> = {
  super_admin: 'Super admin',
  admin: 'Administrator',
  moderator: 'Moderator',
  catalog_editor: 'Katalog muharriri',
  finance: 'Moliya',
  support: "Qo'llab-quvvatlash",
  marketing: 'Marketing',
};

// Kodlar `REJECTION_REASONS` (packages/shared) bilan bir xil bo'lishi shart: admin panel shu kodlarni yuboradi,
// API `moderation_reasons.code` bo'yicha bog'laydi (aks holda sabab bog'lanmaydi va izohga `[kod]` tushadi).
// Eski kodlar (poor_audio, bad_cover, ...) migratsiyada (20261224020000_moderation_reason_codes) qayta nomlangan.
export const MODERATION_REASONS: [RejectionReason, ReturnType<typeof i18n>][] = [
  [
    'low_audio_quality',
    i18n('Audio sifati past', 'Аудио сифати паст', 'Низкое качество аудио', 'Low audio quality'),
  ],
  [
    'cover_low_resolution',
    i18n(
      'Muqova sifati past',
      'Муқова сифати паст',
      'Низкое разрешение обложки',
      'Cover resolution too low',
    ),
  ],
  [
    'cover_inappropriate',
    i18n('Muqova nomaqbul', 'Муқова номақбул', 'Недопустимая обложка', 'Inappropriate cover'),
  ],
  [
    'metadata_incorrect',
    i18n(
      'Metamaʼlumotlar notoʻgʻri',
      'Метамаълумотлар нотўғри',
      'Неверные метаданные',
      'Incorrect metadata',
    ),
  ],
  [
    'copyright_infringement',
    i18n(
      'Mualliflik huquqi buzilgan',
      'Муаллифлик ҳуқуқи бузилган',
      'Нарушение авторских прав',
      'Copyright infringement',
    ),
  ],
  ['duplicate', i18n('Dublikat', 'Дубликат', 'Дубликат', 'Duplicate')],
  [
    'explicit_not_marked',
    i18n(
      '“E” belgisi qoʻyilmagan',
      '“E” белгиси қўйилмаган',
      'Не отмечен знак «E»',
      'Explicit flag missing',
    ),
  ],
  [
    'offensive_content',
    i18n('Haqoratli kontent', 'Ҳақоратли контент', 'Оскорбительный контент', 'Offensive content'),
  ],
  ['spam', i18n('Spam', 'Спам', 'Спам', 'Spam')],
  ['other', i18n('Boshqa sabab', 'Бошқа сабаб', 'Другая причина', 'Other')],
];

// design/sado-template/data.js dan (faqat dev demo uchun)
const DEMO_ARTISTS = [
  {
    key: 1,
    name: 'Shohruhxon',
    bio: "O'zbekistonning eng mashhur pop san'atkorlaridan biri",
    followers: 2500000,
    monthly: 890000,
  },
  {
    key: 2,
    name: 'Yulduz Usmonova',
    bio: "O'zbek estrada yulduzi",
    followers: 3200000,
    monthly: 1200000,
  },
  {
    key: 3,
    name: 'Konsta',
    bio: "O'zbek hip-hop san'atining yetakchisi",
    followers: 890000,
    monthly: 450000,
  },
  {
    key: 4,
    name: 'Rayhon',
    bio: "Pop va R&B uslubida ijod qiluvchi san'atkor",
    followers: 1800000,
    monthly: 670000,
  },
  {
    key: 5,
    name: 'Tohir Sodiqov',
    bio: "Afsonaviy o'zbek san'atkori",
    followers: 4500000,
    monthly: 1500000,
  },
  {
    key: 6,
    name: 'Munisa Rizayeva',
    bio: 'Yangi avlod pop yulduzi',
    followers: 1200000,
    monthly: 520000,
  },
  {
    key: 7,
    name: "Shohjahon Jo'rayev",
    bio: "O'zbek maqom san'atining ustasi",
    followers: 2800000,
    monthly: 980000,
  },
  {
    key: 8,
    name: 'Ozoda Nursaidova',
    bio: "Zamonaviy pop san'atkori",
    followers: 950000,
    monthly: 380000,
  },
  {
    key: 9,
    name: "Sherali Jo'rayev",
    bio: 'Xalq artisti, maqom ustasi',
    followers: 3800000,
    monthly: 1100000,
  },
];

const DEMO_ALBUMS = [
  {
    key: 1,
    title: 'Odamlar Nima Deydi',
    artist: 3,
    year: 2024,
    type: 'album' as const,
    genre: 'hip-hop',
  },
  { key: 2, title: "Yomg'ir", artist: 1, year: 2023, type: 'album' as const, genre: 'milliy-pop' },
  { key: 3, title: 'Bolalar', artist: 5, year: 2023, type: 'album' as const, genre: 'retro' },
  {
    key: 4,
    title: 'Boringga Shukr',
    artist: 6,
    year: 2024,
    type: 'single' as const,
    genre: 'milliy-pop',
  },
  {
    key: 5,
    title: 'Xitlar',
    artist: 2,
    year: 2023,
    type: 'compilation' as const,
    genre: 'estrada',
  },
  { key: 6, title: 'Klassika', artist: 7, year: 2023, type: 'album' as const, genre: 'maqom' },
  { key: 7, title: 'Unutmoq', artist: 4, year: 2024, type: 'single' as const, genre: 'milliy-pop' },
  { key: 8, title: 'Muhabbat', artist: 8, year: 2023, type: 'album' as const, genre: 'milliy-pop' },
  { key: 9, title: 'Klassik', artist: 9, year: 2023, type: 'album' as const, genre: 'maqom' },
  { key: 10, title: 'Sevgi', artist: 4, year: 2023, type: 'ep' as const, genre: 'milliy-pop' },
  { key: 11, title: 'Bahor', artist: 6, year: 2024, type: 'single' as const, genre: 'milliy-pop' },
];

const DEMO_TRACKS = [
  { title: 'Ona', artist: 3, album: 1, sec: 222, plays: 2450000, date: '2024-01-10' },
  { title: "Yomg'ir", artist: 1, album: 2, sec: 195, plays: 5800000, date: '2023-12-15' },
  { title: 'Malikam', artist: 5, album: 3, sec: 245, plays: 8900000, date: '2023-11-20' },
  { title: 'Boringga Shukr', artist: 6, album: 4, sec: 210, plays: 3200000, date: '2024-01-05' },
  { title: 'Qora Atirgullar', artist: 2, album: 5, sec: 252, plays: 12500000, date: '2023-10-01' },
  { title: 'Majnun', artist: 7, album: 6, sec: 310, plays: 7800000, date: '2023-09-15' },
  { title: 'Kelibdi', artist: 5, album: 3, sec: 235, plays: 6700000, date: '2023-08-20' },
  { title: 'Unutmoq', artist: 4, album: 7, sec: 202, plays: 4500000, date: '2024-01-12' },
  { title: 'Maftun', artist: 8, album: 8, sec: 258, plays: 3900000, date: '2023-12-28' },
  { title: 'Sanam', artist: 9, album: 9, sec: 345, plays: 9200000, date: '2023-07-10' },
  { title: 'Qizaloq', artist: 1, album: 2, sec: 228, plays: 4100000, date: '2023-12-15' },
  { title: "Ey Do'stim", artist: 3, album: 1, sec: 242, plays: 1890000, date: '2024-01-10' },
  { title: 'Sevgi', artist: 4, album: 10, sec: 215, plays: 5600000, date: '2023-11-05' },
  { title: 'Ayriliq', artist: 2, album: 5, sec: 268, plays: 8900000, date: '2023-10-01' },
  { title: 'Bahor', artist: 6, album: 11, sec: 198, plays: 2800000, date: '2024-01-08' },
];

async function seedReference() {
  for (const [i, [slug, nameI18n, color]] of GENRES.entries()) {
    await prisma.genre.upsert({
      where: { slug },
      create: { slug, nameI18n, color, sortOrder: i },
      update: { nameI18n, color },
    });
  }
  for (const [i, [slug, nameI18n]] of MOODS.entries()) {
    await prisma.mood.upsert({
      where: { slug },
      create: { slug, nameI18n, sortOrder: i },
      update: { nameI18n },
    });
  }
  // Sozlamalar: faqat yo'q bo'lsa yaratiladi (admin o'zgartirgan qiymat ustidan yozilmaydi).
  for (const [key, def] of Object.entries(SETTINGS)) {
    await prisma.setting.upsert({
      where: { key },
      create: { key, value: def.default as Prisma.InputJsonValue, isPublic: def.public },
      update: { isPublic: def.public },
    });
  }
  const missing = ADMIN_PERMISSIONS.filter((c) => !PERMISSIONS.some(([code]) => code === c));
  if (missing.length) throw new Error(`PERMISSIONS ro'yxatida yo'q: ${missing.join(', ')}`);
  for (const [code, group, description] of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code },
      create: { code, group, description },
      update: { group, description },
    });
  }
  // Ro'yxatdan chiqarilgan (eski nomdagi) ruxsatlar o'chiriladi — role_permissions kaskad bilan tozalanadi.
  const removed = await prisma.permission.deleteMany({
    where: { code: { notIn: [...ADMIN_PERMISSIONS] } },
  });
  if (removed.count) console.log(`Eskirgan ruxsatlar o'chirildi: ${removed.count}`);
  // Super admin: barcha ruxsatlar (grantsAll), faqat boshqa super admin tayinlaydi.
  await prisma.adminRole.upsert({
    where: { code: 'super_admin' },
    create: {
      code: 'super_admin',
      name: ADMIN_ROLE_NAMES.super_admin,
      isSystem: true,
      grantsAll: true,
    },
    update: { grantsAll: true, isSystem: true },
  });
  // Qolgan tizim rollari: ruxsatlar to'plami DEFAULT_ROLE_PERMISSIONS bilan aynan bir xil qilinadi.
  for (const code of BUILTIN_ADMIN_ROLES) {
    if (code === 'super_admin') continue;
    const role = await prisma.adminRole.upsert({
      where: { code },
      create: { code, name: ADMIN_ROLE_NAMES[code], isSystem: true },
      update: { name: ADMIN_ROLE_NAMES[code], isSystem: true },
    });
    const permissions = await prisma.permission.findMany({
      where: { code: { in: [...DEFAULT_ROLE_PERMISSIONS[code]] } },
    });
    await prisma.rolePermission.deleteMany({
      where: { adminRoleId: role.id, permissionId: { notIn: permissions.map((p) => p.id) } },
    });
    for (const p of permissions) {
      await prisma.rolePermission.upsert({
        where: { adminRoleId_permissionId: { adminRoleId: role.id, permissionId: p.id } },
        create: { adminRoleId: role.id, permissionId: p.id },
        update: {},
      });
    }
  }
  for (const [i, [code, labelI18n]] of MODERATION_REASONS.entries()) {
    await prisma.moderationReason.upsert({
      where: { code },
      create: {
        code,
        labelI18n,
        targetTypes: ['track', 'album', 'video', 'lyrics', 'comment', 'artist'],
        sortOrder: i,
      },
      update: { labelI18n },
    });
  }

  // Tariflar (narxlar — namunaviy, admin panelda o'zgartiriladi). Pul: tiyin (1 so'm = 100 tiyin).
  const plans = [
    {
      code: 'individual',
      name: i18n('Individual', 'Индивидуал', 'Индивидуальный', 'Individual'),
      maxMembers: 1,
      month: 2_500_000n,
      year: 25_000_000n,
      isActive: true,
    },
    {
      code: 'duo',
      name: i18n('Duo', 'Дуо', 'Дуо', 'Duo'),
      maxMembers: 2,
      month: 3_500_000n,
      year: 35_000_000n,
      isActive: true,
    },
    {
      code: 'family',
      name: i18n('Oila', 'Оила', 'Семейный', 'Family'),
      maxMembers: 6,
      month: 4_500_000n,
      year: 45_000_000n,
      isActive: true,
    },
    {
      code: 'student',
      name: i18n('Talaba', 'Талаба', 'Студенческий', 'Student'),
      maxMembers: 1,
      month: 1_500_000n,
      year: 15_000_000n,
      isActive: false,
    },
  ];
  const features = {
    adFree: true,
    offline: true,
    maxQuality: 'high',
    unlimitedSkips: true,
    earlyAccess: true,
    videoBackground: true,
    premiumBadge: true,
  };
  for (const [i, p] of plans.entries()) {
    const plan = await prisma.plan.upsert({
      where: { code: p.code },
      create: {
        code: p.code,
        nameI18n: p.name,
        features,
        maxMembers: p.maxMembers,
        isActive: p.isActive,
        sortOrder: i,
        requiresStudentVerification: p.code === 'student',
      },
      update: { nameI18n: p.name, maxMembers: p.maxMembers },
    });
    if ((await prisma.planPrice.count({ where: { planId: plan.id } })) === 0) {
      await prisma.planPrice.createMany({
        data: [
          { planId: plan.id, period: 'month', amountMinor: p.month, trialDays: 30 },
          { planId: plan.id, period: 'year', amountMinor: p.year, trialDays: 30 },
        ],
      });
    }
  }

  const templates: [string, 'artist' | 'label' | 'listener', ReturnType<typeof i18n>, boolean][] = [
    [
      'artist_distribution',
      'artist',
      i18n(
        "San'atkor bilan tarqatish shartnomasi",
        'Санъаткор билан тарқатиш шартномаси',
        'Договор дистрибуции с артистом',
        'Artist distribution agreement',
      ),
      true,
    ],
    [
      'label_distribution',
      'label',
      i18n(
        'Leybl bilan tarqatish shartnomasi',
        'Лейбл билан тарқатиш шартномаси',
        'Договор дистрибуции с лейблом',
        'Label distribution agreement',
      ),
      true,
    ],
    [
      'terms_of_use',
      'listener',
      i18n(
        'Foydalanish shartlari',
        'Фойдаланиш шартлари',
        'Пользовательское соглашение',
        'Terms of use',
      ),
      false,
    ],
    [
      'privacy_policy',
      'listener',
      i18n(
        'Maxfiylik siyosati',
        'Махфийлик сиёсати',
        'Политика конфиденциальности',
        'Privacy policy',
      ),
      false,
    ],
  ];
  for (const [code, audience, titleI18n, requiresSignature] of templates) {
    await prisma.contractTemplate.upsert({
      where: { code },
      create: { code, audience, titleI18n, requiresSignature },
      update: { titleI18n },
    });
  }

  for (const platform of ['ios', 'android'] as const) {
    await prisma.appVersion.upsert({
      where: { platform },
      create: { platform, latestVersion: '1.0.0', minSupportedVersion: '1.0.0' },
      update: {},
    });
  }
}

async function seedSuperAdmin() {
  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD ?? '';
  const phone = process.env.SUPER_ADMIN_PHONE?.trim();
  if (!email && !phone) {
    console.log('SUPER_ADMIN_EMAIL/SUPER_ADMIN_PHONE berilmagan — super admin yaratilmadi');
    return;
  }
  if (email && password && password.length < 12)
    throw new Error("SUPER_ADMIN_PASSWORD kamida 12 belgi bo'lishi kerak");

  const existing = await prisma.user.findFirst({
    where: { OR: [...(email ? [{ email }] : []), ...(phone ? [{ phone }] : [])] },
  });
  const user =
    existing ??
    (await prisma.user.create({
      data: {
        displayName: 'Super Admin',
        email: email || null,
        phone: phone || null,
        phoneVerifiedAt: phone ? new Date() : null,
      },
    }));
  for (const role of ['listener', 'staff'] as const) {
    await prisma.userRole.upsert({
      where: { userId_role: { userId: user.id, role } },
      create: { userId: user.id, role },
      update: {},
    });
  }
  // Admin vakolatlari faqat AdminRole orqali: super_admin = grantsAll.
  const superRole = await prisma.adminRole.findUniqueOrThrow({ where: { code: 'super_admin' } });
  await prisma.adminRoleAssignment.upsert({
    where: { userId_adminRoleId: { userId: user.id, adminRoleId: superRole.id } },
    create: { userId: user.id, adminRoleId: superRole.id },
    update: {},
  });
  if (email && password) {
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    await prisma.authIdentity.upsert({
      where: { provider_providerUserId: { provider: 'email', providerUserId: email } },
      create: {
        userId: user.id,
        provider: 'email',
        providerUserId: email,
        email,
        passwordHash,
        verifiedAt: new Date(),
      },
      update: {},
    });
  }
  if (phone) {
    await prisma.authIdentity.upsert({
      where: { provider_providerUserId: { provider: 'phone', providerUserId: phone } },
      create: { userId: user.id, provider: 'phone', providerUserId: phone, verifiedAt: new Date() },
      update: {},
    });
  }
  console.log(`Super admin: ${user.id} (2FA ixtiyoriy: Hisob xavfsizligi sahifasida yoqiladi)`);
}

async function seedDemo() {
  const genres = new Map((await prisma.genre.findMany()).map((g) => [g.slug, g.id]));
  const artistIds = new Map<number, string>();
  for (const a of DEMO_ARTISTS) {
    const slug = slugify(a.name);
    const artist =
      (await prisma.artist.findFirst({ where: { slug, deletedAt: null } })) ??
      (await prisma.artist.create({
        data: {
          slug,
          name: a.name,
          bio: a.bio,
          verifiedAt: new Date(),
          isClaimable: true,
          followerCount: a.followers,
          monthlyListeners: a.monthly,
          metadata: { demo: true },
        },
      }));
    artistIds.set(a.key, artist.id);
  }
  const albumIds = new Map<number, string>();
  for (const al of DEMO_ALBUMS) {
    const artistId = artistIds.get(al.artist)!;
    const slug = `${slugify(DEMO_ARTISTS.find((x) => x.key === al.artist)!.name)}-${slugify(al.title)}`;
    const album =
      (await prisma.album.findFirst({ where: { slug, deletedAt: null } })) ??
      (await prisma.album.create({
        data: {
          slug,
          title: al.title,
          type: al.type,
          status: 'published',
          genreId: genres.get(al.genre),
          language: 'uz',
          releaseDate: new Date(`${al.year}-01-01`),
          publishedAt: new Date(`${al.year}-01-01`),
          rightsHolderType: 'artist',
          ownerArtistId: artistId,
          metadata: { demo: true },
          artists: { create: { artistId, role: 'primary' } },
        },
      }));
    albumIds.set(al.key, album.id);
  }
  const trackNo = new Map<number, number>();
  for (const t of DEMO_TRACKS) {
    const artistId = artistIds.get(t.artist)!;
    const albumMeta = DEMO_ALBUMS.find((a) => a.key === t.album)!;
    const n = (trackNo.get(t.album) ?? 0) + 1;
    trackNo.set(t.album, n);
    const slug = `${slugify(DEMO_ARTISTS.find((x) => x.key === t.artist)!.name)}-${slugify(t.title)}`;
    if (await prisma.track.findFirst({ where: { slug, deletedAt: null }, select: { id: true } }))
      continue;
    await prisma.track.create({
      data: {
        slug,
        title: t.title,
        releaseTracks: { create: { albumId: albumIds.get(t.album)!, discNumber: 1, position: n } },
        durationMs: t.sec * 1000,
        language: 'uz',
        genreId: genres.get(albumMeta.genre),
        status: 'published',
        publishedAt: new Date(t.date),
        rightsHolderType: 'artist',
        ownerArtistId: artistId,
        playCount: BigInt(t.plays),
        metadata: { demo: true },
        artists: { create: { artistId, role: 'primary' } },
        credits: {
          create: [
            {
              role: 'performer',
              name: DEMO_ARTISTS.find((x) => x.key === t.artist)!.name,
              artistId,
            },
          ],
        },
      },
    });
  }
  for (const [key, id] of albumIds) {
    const agg = await prisma.track.aggregate({
      where: { releaseTracks: { some: { albumId: id } } },
      _count: true,
      _sum: { durationMs: true },
    });
    await prisma.album.update({
      where: { id },
      data: { trackCount: agg._count, durationSec: Math.round((agg._sum.durationMs ?? 0) / 1000) },
    });
    void key;
  }
  console.log(
    `Demo katalog: ${artistIds.size} artist, ${albumIds.size} albom, ${DEMO_TRACKS.length} trek`,
  );
}

async function main() {
  await seedReference();
  // Huquqiy hujjatlar (docs/legal → contract_templates/versions + cms_pages), idempotent.
  console.log(`Huquqiy hujjatlar: ${JSON.stringify(await seedLegal(prisma))}`);
  await seedSuperAdmin();
  const demo =
    (process.env.SEED_DEMO ?? 'true') !== 'false' && process.env.NODE_ENV !== 'production';
  if (demo) await seedDemo();
  console.log('Seed tugadi');
}

if (require.main === module) {
  main()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
