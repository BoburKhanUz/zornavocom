import { commonUz } from '@zornavo/panel-ui';
import { financeUz } from './ext/finance';
import { opsUz } from './ext/ops';
import { reportsUz } from './ext/reports';
import { securityUz } from './ext/security';
import { royaltyUz } from './ext/royalty';
import { bootstrapUz, payoutRequestsUz } from './ext/payout-requests';
import { oqimUz } from './ext/oqim';
import { presaleUz } from './ext/presale';
import { gapsUz } from './ext/gaps';

/** Admin panel matnlari — o'zbek (lotin). Kirill avtomatik transliteratsiya qilinadi. */
export const uz = {
  ...commonUz,
  status: {
    ...commonUz.status,
    new: 'Yangi', in_progress: 'Jarayonda', completed: 'Bajarildi', excluded: 'Chiqarilgan', dismissed: 'Asossiz', received: 'Qabul qilindi', content_hidden: 'Kontent yashirilgan',
    disputed: 'Eʼtiroz bildirilgan', upheld: 'Tasdiqlangan', awaiting_approval: 'Tasdiq kutilmoqda', preview: "Koʻrib chiqish", healthy: 'Sogʻlom', degraded: 'Sekinlashgan', down: 'Ishlamayapti',
    high: 'Yuqori', normal: 'Oddiy', calculated: 'Hisoblangan', calculating: 'Hisoblanmoqda', declined: 'Rad etilgan', accepted: 'Qabul qilingan', superseded: 'Eskirgan', queued: 'Navbatda', sent: 'Yuborilgan', success: 'Muvaffaqiyatli',
  },
  app: { name: 'ZoʻrNavo Admin', tagline: 'Platformani boshqarish paneli' },
  roles: { super_admin: 'Super admin', admin: 'Administrator', moderator: 'Moderator', catalog_editor: 'Katalog muharriri', finance: 'Moliya', support: "Qoʻllab-quvvatlash", marketing: 'Marketing' },
  nav: {
    groupOverview: 'Umumiy', groupContent: 'Kontent', groupEditorial: 'Muharrirlik', groupPeople: 'Foydalanuvchilar', groupArtists: "Sanʼatkorlar", groupTrust: 'Xavfsizlik va huquq',
    groupMoney: 'Moliya', groupGrowth: 'Marketing', groupOps: 'Tizim', groupSecurity: 'Admin xavfsizligi',
    dashboard: 'Bosh sahifa', analytics: 'Analitika', moderation: 'Moderatsiya', catalog: 'Katalog', import: 'Ommaviy import', duplicates: 'Dublikatlar', history: 'Tahrirlar tarixi',
    home: 'Bosh sahifa tuzilmasi', playlists: 'Muharrir pleylistlari', premieres: 'Premyeralar', banners: 'Bannerlar', pages: 'Statik sahifalar', translations: 'Tarjimalar',
    users: 'Foydalanuvchilar', support: "Qoʻllab-quvvatlash", privacy: "Maʼlumot soʻrovlari", artists: "Sanʼatkor va leybllar", contracts: 'Shartnomalar', fraud: 'Firibgarlik',
    copyright: 'Mualliflik huquqi', reports: 'Shikoyatlar', plans: 'Tariflar', payments: "Toʻlovlar", royalties: 'Royalti', finance: 'Moliya paneli', ads: 'Reklama', notifications: 'Bildirishnomalar',
    health: 'Tizim holati', flags: 'Funksiya bayroqlari', settings: 'Sozlamalar', admins: 'Adminlar', roles: 'Rollar va ruxsatlar', approvals: 'Toʻrt koʻz tasdiqlari',
    logins: 'Kirishlar tarixi', ip: 'IP ruxsat roʻyxati', audit: 'Audit jurnali', integrations: 'Integratsiyalar',
  },
  login: {
    enrolStart: "Birinchi kirish: 2FA ni sozlash", enrolTokenLabel: 'Enrolment tokeni', enrolTokenHint: "Bosh admin sizga shaxsan bergan bir martalik token (24 soat amal qiladi).", enrolContinue: 'Davom etish',
    secretLabel: "QR skanerlanmasa, kalitni qoʻlda kiriting", recoveryTitle: 'Zaxira kodlarni saqlang', recoveryBody: "Bu kodlar faqat hozir koʻrsatiladi. Ularni xavfsiz joyda saqlang.", enrolDone: "2FA yoqildi. Kirish uchun ilovadagi keyingi kodni kiriting.",
    errEnrolRequired: "2FA ni yoqish uchun bosh admin bergan enrolment tokeni kerak.", errEnrolInvalid: "Enrolment tokeni notoʻgʻri yoki muddati tugagan.", errAlreadyEnabled: "Bu akkauntda 2FA allaqachon yoqilgan — ilovadagi kodni kiriting.",
    title: 'Admin panelga kirish', subtitle: 'Faqat ZoʻrNavo xodimlari uchun. Barcha harakatlar audit jurnaliga yoziladi.', totpTitle: 'Ikki bosqichli tasdiqlash',
    totpBody: 'Autentifikator ilovasidagi 6 xonali kodni kiriting.', totpSetupTitle: '2FA ni sozlang', totpSetupBody: "Admin panelda 2FA majburiy. QR kodni autentifikator ilovasida skanerlang va kodni kiriting.",
    useBackup: 'Zaxira kod bilan kirish', backupCode: 'Zaxira kod', mockHint: 'Namuna rejim: istalgan email/parol, 2FA kodi — {code}', persona: 'Rol (namuna)', back: 'Boshqa akkaunt',
    forbidden: "Bu akkauntda admin huquqi yoʻq", locked: "Juda koʻp urinish. 15 daqiqadan keyin qayta urinib koʻring.",
  },
  session: {
    impersonating: '{name} sifatida koʻryapsiz — faqat oʻqish rejimi. Barcha harakatlar audit jurnaliga yozilmoqda.', exitImpersonation: 'Chiqish', forbiddenTitle: "Bu boʻlimga ruxsat yoʻq",
    forbiddenBody: "Rolingiz bu boʻlimni koʻrishga ruxsat bermaydi. Kerak boʻlsa, super admin bilan bogʻlaning.", toDashboard: 'Bosh sahifaga', apiNote: "Ruxsatlar API tomonida ham tekshiriladi.",
    signedInAs: '{name} · {role}',
  },
  cols: {
    name: 'Nomi', title: 'Sarlavha', artist: "Sanʼatkor", user: 'Foydalanuvchi', email: 'Email', phone: 'Telefon', status: 'Holati', type: 'Turi', date: 'Sana', created: 'Yaratilgan',
    updated: 'Yangilangan', amount: 'Summa', provider: 'Provayder', plan: 'Tarif', country: 'Davlat', region: 'Viloyat', role: 'Rol', roles: 'Rollar', tracks: 'Treklar', streams: 'Tinglashlar',
    listeners: 'Tinglovchilar', followers: 'Obunachilar', priority: 'Muhimlik', reason: 'Sabab', subject: 'Mavzu', assignee: "Masʼul", version: 'Versiya', signatures: 'Imzolar',
    price: 'Narx', trial: 'Sinov kunlari', code: 'Kod', discount: 'Chegirma', used: 'Ishlatilgan', validUntil: 'Amal qiladi', period: 'Davr', impressions: "Koʻrsatishlar", clicks: 'Bosishlar',
    ctr: 'CTR', schedule: 'Jadval', audience: 'Auditoriya', action: 'Amal', target: 'Obyekt', ip: 'IP manzil', device: 'Qurilma', result: 'Natija', admin: 'Admin', key: 'Kalit',
    rollout: 'Ulush', description: 'Tavsif', score: 'Ball', label: 'Leybl', album: 'Albom', genre: 'Janr', duration: 'Davomiyligi', locale: 'Til', slug: 'Manzil', lastLogin: 'Oxirgi kirish',
    registered: "Roʻyxatdan oʻtgan", requestedBy: "Soʻragan", decidedBy: 'Qaror qilgan', claimant: 'Daʼvogar', note: 'Izoh', position: "Oʻrni", items: 'Elementlar', count: 'Soni', note2: 'Izoh',
  },
  perms: {
    'dashboard.view': "Bosh sahifani koʻrish", 'analytics.view': 'Analitika', 'moderation.review': 'Moderatsiya', 'moderation.takedown': 'Kontentni olib tashlash', 'catalog.read': "Katalogni koʻrish",
    'catalog.write': 'Katalogni tahrirlash', 'catalog.merge': 'Dublikatlarni birlashtirish', 'catalog.import': 'Ommaviy import', 'editorial.manage': 'Muharrirlik', 'cms.manage': 'Sahifalar va tarjimalar',
    'users.read': "Foydalanuvchilarni koʻrish", 'users.block': 'Bloklash va sessiyalarni bekor qilish', 'users.roles': 'Foydalanuvchi rollarini berish', 'users.impersonate': 'Foydalanuvchi sifatida koʻrish', 'support.manage': "Qoʻllab-quvvatlash",
    'privacy.manage': "Maʼlumot soʻrovlari", 'partners.manage': "Sanʼatkorlar va leybllar", 'contracts.manage': 'Shartnomalar', 'fraud.review': 'Firibgarlikni tekshirish', 'copyright.manage': 'Mualliflik huquqi',
    'plans.manage': 'Tariflar va promokodlar', 'billing.read': "Toʻlovlarni koʻrish", 'billing.refund': 'Pulni qaytarish', 'royalty.read': "Royaltini koʻrish", 'royalty.calculate': 'Royalti hisoblash',
    'royalty.approve': 'Royaltini tasdiqlash', 'payouts.execute': "Royalti toʻlovlarini amalga oshirish", 'ads.manage': 'Reklama', 'notifications.send': 'Bildirishnoma yuborish', 'settings.manage': 'Platforma sozlamalari',
    'ops.view': "Tizim holatini koʻrish", 'ops.manage': 'Tizimni boshqarish', 'flags.manage': 'Funksiya bayroqlari', 'admins.manage': 'Adminlarni boshqarish', 'roles.manage': 'Admin rollarini boshqarish',
    'security.manage': 'Xavfsizlik sozlamalari', 'audit.read': 'Audit jurnali', 'integrations.manage': 'Integratsiya kalitlari seyfi',
  },
  dashboard: {
    title: 'Bosh sahifa', subtitle: 'Platformaning bugungi holati', realtime: 'Hozir tinglayapti', dau: 'Kunlik faol (DAU)', newUsers: "Yangi roʻyxatdan oʻtganlar", streams: 'Tinglashlar (24 soat)',
    queue: 'Moderatsiya navbati', queueCta: "Navbatni ochish", streamsChart: 'Tinglashlar, 30 kun', tasks: 'Sizni kutayotgan ishlar', tasksEmpty: 'Hamma ishlar bajarilgan', systemOk: 'Barcha tizimlar ishlayapti',
    systemIssues: '{count} ta xizmatda muammo', topTracks: 'Bugungi top treklar', pendingApprovals: 'tasdiq kutayotgan soʻrov', openTickets: 'ochiq murojaat', fraudFlags: 'shubhali faollik', takedowns: 'huquq shikoyati',
    applications: "sanʼatkor arizasi",
  },
  analytics: {
    title: 'Analitika', subtitle: 'Foydalanuvchilar, tinglashlar va qidiruv', realtime: 'Real vaqtda', listenersNow: 'tinglovchi hozir', dau: 'DAU', wau: 'WAU', mau: 'MAU', stickiness: 'DAU/MAU',
    retention: 'Saqlanish kogortalari', retentionHint: "Roʻyxatdan oʻtgan haftasi boʻyicha keyingi haftalarda qaytganlar ulushi", cohort: 'Kogorta', week: '{n}-hafta', funnel: "Roʻyxatdan oʻtish → birinchi tinglash",
    funnelSteps: { visit: 'Ilovani ochdi', signup: "Roʻyxatdan oʻtdi", verify: 'Telefonni tasdiqladi', firstPlay: 'Birinchi tinglash', day7: '7-kuni qaytdi' }, topSearches: "Eng koʻp qidirilgan", zeroSearches: 'Natijasiz qidiruvlar',
    zeroHint: "Katalogda yoʻq kontent — sotib olish yoki qoʻshish uchun signal", query: "Soʻrov", geo: "Viloyatlar boʻyicha", platforms: 'Platformalar', usersChart: 'Faol foydalanuvchilar',
  },
  moderation: {
    releaseTypes: { single: 'Singl', ep: 'EP', album: 'Albom', compilation: "Toʻplam" }, title: 'Moderatsiya', subtitle: "Yangi kontentni tekshiring. Yorliqlar: A — tasdiqlash, R — rad etish, J/K — keyingi/oldingi, Space — ijro.", approve: 'Tasdiqlash', reject: 'Rad etish',
    approved: 'Tasdiqlandi', rejected: 'Rad etildi', reasonTitle: 'Rad etish sababi', reasonHint: "Sanʼatkor shu sababni koʻradi", note: "Qoʻshimcha izoh", notePlaceholder: "Sanʼatkorga nimani tuzatish kerakligini yozing…",
    reasons: {
      low_audio_quality: 'Audio sifati past', cover_low_resolution: 'Muqova sifati past', cover_inappropriate: 'Muqova nomaqbul', metadata_incorrect: "Maʼlumotlar notoʻgʻri", copyright_infringement: 'Mualliflik huquqi buzilgan', duplicate: 'Dublikat',
      explicit_not_marked: '18+ belgilanmagan', offensive_content: 'Haqoratli kontent', spam: 'Spam', other: 'Boshqa',
    },
    queueEmpty: "Navbat boʻsh", queueEmptyBody: "Yangi kontent kelganda shu yerda paydo boʻladi.", diff: "Oʻzgarishlar", before: 'Oldin', after: 'Keyin', checks: 'Avtomatik tekshiruvlar',
    submittedBy: 'Yuborgan', autoApprove: 'Avto-tasdiqlashga mos', bulkApprove: 'Tanlanganlarni tasdiqlash', bulkReject: 'Tanlanganlarni rad etish', bulkDone: '{count} ta element: {action}',
    types: { track: 'Trek', album: 'Albom', video: 'Video', comment: 'Izoh', profile: 'Profil' }, explicit: '18+', all: 'Hammasi', shortcuts: 'Yorliqlar', noCover: "Muqova yoʻq", play: 'Ijro', pause: 'Pauza',
    newField: 'yangi', removed: "oʻchirilgan", selectedCount: '{count} ta tanlandi', listLabel: 'Moderatsiya navbati',
  },
  catalog: {
    title: 'Katalog', subtitle: "Sanʼatkorlar, albomlar, treklar va janrlar", tabArtists: "Sanʼatkorlar", tabAlbums: 'Albomlar', tabTracks: 'Treklar', tabGenres: 'Janrlar', addGenre: "Janr qoʻshish",
    genreNames: 'Janr nomi 4 tilda', verified: 'Tasdiqlangan', takeDown: 'Olib tashlash', restore: 'Qaytarish', takenDown: 'Olib tashlandi', editHistory: 'Tahrirlar tarixi', genreSaved: 'Janr saqlandi',
    active: 'Faol', hidden: 'Yashirilgan',
  },
  import: {
    title: 'Ommaviy import', subtitle: 'CSV metadata + ZIP audio/muqova arxivi orqali koʻp relizni bir vaqtda yuklash', step1: 'Fayllar', step2: 'Tekshiruv', step3: 'Import',
    csv: 'Metadata (CSV)', csvHint: 'Ustunlar: release_title, artist, track_title, isrc, genre, language, explicit, release_date, audio_file, cover_file', zip: 'Audio va muqovalar (ZIP)',
    zipHint: 'CSV dagi fayl nomlari ZIP ichidagi fayllarga mos boʻlishi kerak', template: 'Namuna CSV', validate: 'Tekshirish', report: 'Tekshiruv hisoboti', rows: 'Qatorlar', ok: 'Tayyor',
    warnings: 'Ogohlantirish', errors: 'Xato', row: 'Qator', field: 'Maydon', message: 'Xabar', start: '{count} ta qatorni import qilish', skipErrors: "Xatoli qatorlar oʻtkazib yuboriladi",
    issues: { required: "Majburiy maydon boʻsh", isrc_format: "ISRC formati notoʻgʻri", isrc_duplicate: 'Bu ISRC {row}-qatorda ham bor', isrc_auto: 'ISRC avtomatik beriladi', boolean: "true/false boʻlishi kerak", date_format: 'Sana YYYY-MM-DD formatida boʻlsin', audio_ext: 'Faqat WAV, FLAC yoki MP3', not_in_zip: "Fayl ZIP ichida yoʻq", image_ext: 'Faqat JPG yoki PNG', no_cover: "Muqova yoʻq — reliz muqovasi ishlatiladi" },
    loadSample: 'Namuna bilan sinab koʻrish', missingColumns: "Majburiy ustunlar yoʻq: {cols}",
    importing: 'Import qilinmoqda…', done: 'Import yakunlandi: {count} ta trek moderatsiyaga yuborildi', again: 'Yana import', downloadReport: 'Hisobotni yuklab olish',
  },
  duplicates: {
    title: 'Dublikatlar', subtitle: 'Audio barmoq izi va metadata oʻxshashligi boʻyicha topilgan nusxalar', similarity: "Oʻxshashlik", metadata: 'Metamaʼlumotlar', keep: 'Asosiy sifatida qoldirish', merge: 'Birlashtirish',
    notDuplicate: 'Dublikat emas', merged: 'Birlashtirildi: statistika va pleylistlar asosiy yozuvga oʻtkazildi', dismissed: 'Belgilandi: dublikat emas', empty: 'Dublikatlar topilmadi', primary: 'Asosiy',
    fingerprint: 'Audio barmoq izi', mergeConfirm: 'Birlashtirilsinmi?', mergeBody: "Ikkinchi yozuv oʻchiriladi, tinglashlar, layklar va pleylistlardagi oʻrni asosiy yozuvga oʻtadi. Amalni tahrirlar tarixidan qaytarish mumkin.",
  },
  history: {
    title: 'Tahrirlar tarixi', subtitle: "Katalog metadata oʻzgarishlari, farqlar va qaytarish", revert: 'Qaytarish', reverted: "Oʻzgarish qaytarildi", field: 'Maydon', changedBy: "Oʻzgartirgan",
    revertConfirm: "Bu oʻzgarish qaytarilsinmi?", revertBody: 'Qiymat oldingi holatiga qaytadi va yangi tarix yozuvi yaratiladi.',
  },
  home: {
    title: 'Bosh sahifa tuzilmasi', subtitle: "Ilova bosh sahifasidagi boʻlimlar tartibi — tillar boʻyicha va jadval bilan", locale: 'Til', addSection: "Boʻlim qoʻshish", publish: "Eʼlon qilish",
    published: "Bosh sahifa yangilandi", visible: "Koʻrinadi", hiddenSection: 'Yashirilgan', scheduleFrom: 'Boshlanishi', scheduleTo: 'Tugashi', always: 'Doimiy', drag: 'Tartibini oʻzgartirish uchun torting',
    preview: "Ilovada koʻrinishi", types: { hero_banner: 'Banner karuseli', premieres: 'Premyeralar', trending: 'Trenddagilar', new_releases: 'Yangi relizlar', recommendations: 'Siz uchun', editorial_playlists: 'Muharrir pleylistlari', charts: 'Chartlar', genres: 'Janrlar', moods: 'Kayfiyatlar', artists: "Sanʼatkorlar", videos: 'Videolar', custom: 'Maxsus boʻlim' },
    unsaved: "Saqlanmagan oʻzgarishlar", sectionTitle: "Boʻlim sarlavhasi",
  },
  playlists: {
    title: 'Muharrir pleylistlari', subtitle: "Pleylist yarating, treklarni torting va eʼlon qilishni rejalashtiring", new: 'Yangi pleylist', addTracks: "Trek qoʻshish", searchTracks: 'Trek qidiring…',
    publishAt: "Eʼlon qilish vaqti", publishNow: "Hozir eʼlon qilish", schedule: 'Rejalashtirish', scheduled: "{date} da eʼlon qilinadi", saved: 'Pleylist saqlandi', emptyTracks: "Treklarni chapdagi qidiruvdan qoʻshing",
    totalDuration: '{count} ta trek · {duration}', cover: 'Muqova', description: 'Tavsif', name: 'Nomi',
  },
  premieres: { title: 'Premyeralar va tavsiya etilganlar', subtitle: "Reliz premyerasi va bosh sahifada koʻrsatish jadvali", add: 'Premyera qoʻshish', featured: 'Tavsiya etilgan', premiere: 'Premyera', slot: 'Joy' },
  banners: { title: 'Bannerlar', subtitle: 'Bosh sahifa karuseli uchun bannerlar', add: "Banner qoʻshish", link: 'Havola', ctr: 'CTR', saved: 'Banner saqlandi' },
  pages: {
    title: 'Statik sahifalar', subtitle: "Foydalanish shartlari, maxfiylik siyosati va boshqa sahifalar — 4 tilda", new: 'Yangi sahifa', body: 'Matn', bodyHint: "Oddiy matn yoki Markdown. HTML qabul qilinmaydi.",
    published: "Eʼlon qilingan", draft: 'Qoralama', saved: 'Sahifa saqlandi', missingLocale: '{locale} tarjimasi yoʻq', lastEdited: 'Oxirgi tahrir: {date}',
  },
  translations: {
    title: 'Tarjimalar', subtitle: "Ilova matnlari 4 tilda. Boʻsh maydonlar tarjima kutmoqda.", key: 'Kalit', missingOnly: 'Faqat tarjimasizlar', progress: '{locale}: {percent}%', saved: 'Tarjima saqlandi',
    autoCyrl: "Kirillni lotindan avtomatik toʻldirish", filled: '{count} ta kirill tarjima toʻldirildi',
  },
  /** W35: o'z hisobim xavfsizligi (2FA zaxira kodlari) va foydalanuvchi 2FA holati. */
  accountSecurity: {
    title: 'Hisob xavfsizligi', subtitle: "Ikki bosqichli tasdiqlash va zaxira kodlar", menu: 'Hisob xavfsizligi', twofa: 'Ikki bosqichli tasdiqlash (2FA)',
    twofaOn: 'Yoqilgan', twofaOff: "Oʻchirilgan", userMfa: '2FA va zaxira kodlar', userMfaOff: "Foydalanuvchida 2FA yoqilmagan", userCodesLeft: 'Qolgan zaxira kodlar',
    userCodesGenerated: 'Kodlar yaratilgan', userCodesNever: 'Hali yaratilmagan', userCodesHint: "Kodlarning oʻzi hech qachon koʻrsatilmaydi — faqat soni.",
  },
  users: {
    title: 'Foydalanuvchilar', subtitle: 'Qidiruv, bloklash, sessiyalar va rollar', searchPlaceholder: 'Ism, telefon, email yoki ID…', block: 'Bloklash', unblock: 'Blokdan chiqarish', ban: 'Bloklash',
    banTitle: '{name} bloklansinmi?', banReason: 'Sabab', banDuration: 'Muddat', durations: { d1: '1 kun', d7: '7 kun', d30: '30 kun', forever: 'Doimiy' }, banned: 'Foydalanuvchi bloklandi', unbanned: 'Blokdan chiqarildi',
    banReasons: { spam: 'Spam', abuse: 'Haqorat / bezovta qilish', fraud: 'Firibgarlik / sunʼiy tinglash', copyright: 'Mualliflik huquqi buzilishi', other: 'Boshqa' },
    revokeSessions: 'Barcha sessiyalarni yakunlash', sessionsRevoked: 'Sessiyalar yakunlandi', assignRoles: 'Rollarni oʻzgartirish', rolesUpdated: 'Rollar yangilandi', viewAs: 'Foydalanuvchi sifatida koʻrish',
    profile: 'Profil', sessions: 'Faol sessiyalar', activity: 'Faollik', listening: "Oxirgi tinglaganlari", subscription: 'Obuna', blockedUntil: '{date} gacha bloklangan', registeredAt: "Roʻyxatdan oʻtgan: {date}",
    viewAsTitle: '{name} ilovasi', library: 'Kutubxona', likedTracks: 'Yoqtirgan treklar', playlistsCount: 'Pleylistlar', following: 'Obunalar', readonly: "Faqat oʻqish — hech narsani oʻzgartirib boʻlmaydi",
  },
  support: {
    title: "Qoʻllab-quvvatlash", subtitle: 'Foydalanuvchi murojaatlari', reply: 'Javob yozish', send: 'Yuborish', assignMe: "Oʻzimga olish", resolve: 'Hal qilindi deb belgilash', resolved: 'Murojaat yopildi',
    replied: 'Javob yuborildi', categories: { feedback: 'Taklif', complaint: 'Shikoyat', payment: "Toʻlov", account: 'Akkaunt', content: 'Kontent', bug: 'Xatolik' }, empty: 'Murojaat tanlang', templates: 'Tayyor javoblar', cannedGreeting: "Assalomu alaykum! Murojaatingiz uchun rahmat. Ilovani yangilab, qayta urinib koʻring.", cannedPayment: "Toʻlov 15 daqiqa ichida tasdiqlanadi. Agar Premium yoqilmasa, chek raqamini yuboring.",
  },
  privacy: { title: "Maʼlumot soʻrovlari", subtitle: "Shaxsiy maʼlumotlarni eksport qilish va oʻchirish soʻrovlari (30 kun ichida)", export: 'Eksport', delete: "Oʻchirish", process: 'Bajarish', processed: "Soʻrov bajarildi", due: 'Muddat', deleteConfirm: 'Akkaunt butunlay oʻchirilsinmi?', deleteBody: "Bu amalni qaytarib boʻlmaydi. Moliyaviy yozuvlar qonun boʻyicha anonimlashtirilgan holda saqlanadi." },
  artists: {
    title: "Sanʼatkor va leybllar", subtitle: 'Arizalar, tasdiq belgisi, sahifa daʼvolari va avto-tasdiqlash', tabApplications: 'Arizalar', tabArtists: "Sanʼatkorlar", tabLabels: 'Leybllar', tabClaims: 'Sahifa daʼvolari',
    approve: 'Tasdiqlash', reject: 'Rad etish', verify: 'Tasdiq belgisini berish', unverify: 'Tasdiq belgisini olish', autoApprove: 'Avto-tasdiqlash', autoApproveHint: "Ishonchli sanʼatkor relizlari moderatsiyasiz chiqadi",
    linkUser: "Foydalanuvchiga bogʻlash", documents: 'Hujjatlar', applicant: 'Arizachi', kind: 'Turi', artist: "Sanʼatkor", label: 'Leybl', claimTarget: 'Daʼvo qilingan sahifa', evidence: 'Dalil',
    approved: 'Tasdiqlandi', rejectedMsg: 'Rad etildi', updated: 'Yangilandi',
  },
  contracts: {
    title: 'Shartnomalar', subtitle: 'Shablonlar, versiyalar va imzolar', tabTemplates: 'Shablonlar', tabSignatures: 'Imzolar', newVersion: 'Yangi versiya', publishVersion: "Versiyani eʼlon qilish",
    published: "Yangi versiya eʼlon qilindi — sanʼatkorlardan qayta imzo soʻraladi", body: 'Shartnoma matni', changes: "Oʻzgarishlar izohi", currentVersion: 'Joriy versiya', signedAt: 'Imzolangan', hash: 'Xesh',
    publishConfirm: "Yangi versiya eʼlon qilinsinmi?", publishBody: "Barcha faol sanʼatkor va leybllarga qayta imzolash soʻrovi yuboriladi.",
  },
  fraud: {
    title: 'Firibgarlik', subtitle: "Sunʼiy tinglashlar va shubhali faollik", score: 'Xavf balli', signals: 'Signallar', exclude: 'Royaltidan chiqarish', dismiss: 'Asossiz', excluded: "Tinglashlar royaltidan chiqarildi",
    dismissedMsg: 'Belgi olib tashlandi', streams: 'Shubhali tinglashlar', signalTypes: { looping: 'Bir trekni takroriy tinglash', ip_cluster: 'Bir IP guruhidan', device_farm: 'Qurilma fermasi', short_plays: 'Juda qisqa tinglashlar', new_accounts_burst: 'Yangi akkauntlar toʻdasi' },
  },
  copyright: {
    title: 'Mualliflik huquqi', subtitle: "Olib tashlash soʻrovlari va eʼtirozlar", hide: 'Kontentni yashirish', restore: 'Qaytarish', uphold: 'Shikoyatni tasdiqlash', reject: 'Shikoyatni rad etish',
    counter: "Eʼtiroz", hidden: 'Kontent yashirildi', restored: 'Kontent qaytarildi', workflow: 'Jarayon', steps: { received: 'Qabul qilindi', content_hidden: 'Yashirildi', disputed: "Eʼtiroz", resolved: 'Hal qilindi' },
  },
  plans: {
    title: 'Tariflar', subtitle: 'Narxlar, sinov muddati va promokodlar', allFree: 'Hamma uchun bepul rejim', allFreeHint: "Yoqilganda barcha Premium imkoniyatlar hamma uchun ochiq, toʻlov olinmaydi",
    allFreeOn: 'Bepul rejim yoqildi', allFreeOff: "Bepul rejim oʻchirildi", promo: 'Promokodlar', newPromo: 'Yangi promokod', names: { free: 'Bepul', individual: 'Individual', duo: 'Duo', family: 'Oila', student: 'Talaba' },
    members: '{count} kishigacha', perMonth: "soʻm / oy", savedPlan: 'Tarif saqlandi', trialDays: 'Sinov kunlari', price: 'Oylik narx', active: 'Faol',
  },
  payments: { title: "Toʻlovlar", subtitle: "Click, Payme, Uzum va karta toʻlovlari (faqat oʻqish)", refund: 'Qaytarish', refunded: "Pul qaytarildi", refundConfirm: "{amount} qaytarilsinmi?", refundBody: "Mablagʻ foydalanuvchining toʻlov usuliga qaytariladi. Obuna davr oxirida tugaydi.", total: 'Jami tushum' },
  royalties: {
    title: 'Royalti', subtitle: 'Oylik hisob-kitob: koʻrib chiqish → ikki kishilik tasdiq → toʻlov', run: 'Hisoblashni boshlash', preview: "Koʻrib chiqish", requestApproval: "Tasdiq soʻrash",
    approve: 'Tasdiqlash', approvalNeeded: "Ikkinchi admin tasdigʻi kerak", ownRequest: "Oʻzingiz yaratgan soʻrovni tasdiqlay olmaysiz (toʻrt koʻz qoidasi)", pool: 'Fond', platformShare: 'Platforma ulushi',
    payable: "Toʻlanadigan", excludedStreams: 'Chiqarilgan tinglashlar', exportCsv: "Toʻlov paketini CSV eksport", requested: "Tasdiq soʻrovi yuborildi", approved: 'Royalti tasdiqlandi', topPayees: 'Eng katta oluvchilar',
    stage: 'Bosqich', freeNote: "Platforma bepul rejimda — fond 0 soʻm, lekin tinglashlar hisobga olinmoqda.",
  },
  finance: { title: 'Moliya paneli', subtitle: "Tushum, obunalar va qaytarishlar", mrr: 'Oylik takroriy tushum (MRR)', arpu: 'ARPU', subs: 'Faol obunalar', churn: 'Ketish (churn)', revenueChart: 'Tushum dinamikasi', byProvider: "Toʻlov tizimlari", refunds: 'Qaytarishlar' },
  ads: {
    title: 'Reklama', subtitle: 'Banner, video va pleyer muqovasi reklamalari', new: 'Yangi kampaniya', types: { banner: 'Banner', video: 'Video', player_cover: 'Pleyer muqovasi', audio: 'Audio' }, targeting: 'Nishon',
    frequency: 'Chastota', frequencyHint: 'Har {n} ta trekdan keyin', budget: 'Limit', pause: "Toʻxtatish", resume: 'Davom ettirish', paused: "Kampaniya toʻxtatildi", resumed: 'Kampaniya davom etmoqda', saved: 'Kampaniya saqlandi',
    advertiser: 'Reklama beruvchi', start: 'Boshlanishi', end: 'Tugashi', allRegions: 'Barcha viloyatlar', freeOnly: 'Faqat bepul foydalanuvchilarga',
  },
  notifications: {
    title: 'Bildirishnomalar', subtitle: 'Push kampaniyalar va ilova ichidagi xabarlar', compose: 'Yangi xabar', titleField: 'Sarlavha', body: 'Matn', segment: 'Segment', segments: { all: 'Hamma', free: 'Bepul', premium: 'Premium', inactive7: '7 kun faol emas', artists: "Sanʼatkorlar" },
    sendAt: 'Yuborish vaqti', now: 'Hozir', later: 'Rejalashtirish', send: 'Yuborish', scheduled: 'Rejalashtirildi', sentMsg: 'Yuborildi', reach: 'Qamrov', opened: 'Ochilgan', preview: "Telefonda koʻrinishi",
  },
  health: {
    title: 'Tizim holati', subtitle: 'Xizmatlar, navbatlar, transkodlash, SMS va saqlash', services: 'Xizmatlar', queues: 'Navbatlar', waiting: 'Kutmoqda', active: 'Faol', failed: 'Xato', workers: 'Workerlar',
    queue: 'Navbat', per24h: '/ 24 soat', failedJobs: 'Xato bergan transkodlash vazifalari', retry: 'Qayta urinish', retried: 'Vazifa navbatga qaytarildi', retryAll: 'Hammasini qayta urinish', sms: 'SMS provayderlar', delivery: 'Yetkazish',
    balance: 'Balans', storage: 'Saqlash', storageCost: 'Oylik xarajat', maintenance: 'Texnik ishlar rejimi', maintenanceHint: 'Yoqilganda ilova foydalanuvchilarga xabar koʻrsatadi', latency: 'Kechikish',
    uptime: 'Ishlash vaqti', error: 'Xato', attempts: 'Urinishlar',
  },
  flags: {
    title: 'Funksiya bayroqlari', subtitle: 'Yangi imkoniyatlarni foiz boʻyicha va nishonli yoqish', new: 'Yangi bayroq', rollout: 'Ulush', platforms: 'Platformalar', locales: 'Tillar', plans: 'Tariflar',
    saved: 'Bayroq yangilandi', allUsers: 'Hamma', minVersion: 'Minimal ilova versiyasi', forceUpdate: "Majburiy yangilash", forceUpdateHint: 'Eski versiyadagilar ilovani yangilamaguncha foydalana olmaydi',
  },
  settings: {
    sentForApproval: "Tasdiqlashga yuborildi", sentForApprovalBody: "{count} ta sozlama boshqa admin tasdiqlagach kuchga kiradi.", unsupported: "Bu maydonlar hali APIʼda yoʻq va saqlanmadi: {fields}",
    title: 'Sozlamalar', subtitle: 'Platforma qoidalari. Oʻzgartirish ikkinchi tasdiq va qayta autentifikatsiya talab qiladi.', tabPlayback: 'Ijro va reklama', tabSms: 'SMS', tabLocales: 'Tillar',
    tabApp: 'Ilova', tabMoney: 'Moliya', skipLimit: "Soatiga oʻtkazib yuborish limiti (bepul)", skipLimitHint: '0 — cheksiz', welcomeTrial: "Xush kelibsiz Premium sinovi, kun", welcomeTrialHint: "Yangi foydalanuvchilarga bepul Premium (karta shart emas). 0 — oʻchiq", shuffleOnly: "Bepul tarifda faqat aralash ijro", shuffleOnlyHint: "Albom, pleylist va “Yoqqanlar”da trek tanlab boʻlmaydi, “bittasini takrorlash” oʻchiq", adFrequency: 'Reklama chastotasi', adFrequencyHint: 'Bepul foydalanuvchilarga har N trekdan keyin', videoAdFrequency: 'Video reklama chastotasi', videoAdFrequencyHint: 'Bepul foydalanuvchilarga har N-klip oldidan (0 — oʻchiq; YouTube kliplarida reklama yoʻq)', videoAdSkip: 'Video reklamani oʻtkazish, s', videoAdSkipHint: 'Shuncha soniyadan keyin «Oʻtkazish» tugmasi faollashadi',
    minPlay: "Tinglash hisoblanadigan minimal vaqt (soniya)", minPlayHint: "Royalti va statistika uchun. Standart — 30 soniya", smsOrder: 'SMS provayderlar tartibi', smsOrderHint: "Birinchisi ishlamasa, keyingisiga oʻtadi",
    locales: 'Faol tillar', defaultLocale: 'Standart til', announcement: "Eʼlon banneri", announcementHint: "Ilova tepasida barcha foydalanuvchilarga koʻrinadi", announcementText: "Eʼlon matni ({locale})",
    tone: 'Uslub', toneInfo: "Maʼlumot", toneWarning: 'Ogohlantirish', share: 'Platforma ulushi (%)', minPayout: "Minimal toʻlov (soʻm)", saved: "Sozlamalar saqlandi", saveRequest: "Saqlash",
    unsaved: "Saqlanmagan oʻzgarishlar bor", minIos: 'iOS minimal versiya', minAndroid: 'Android minimal versiya', maintenanceMessage: 'Texnik ishlar xabari', fourEyes: "Bu oʻzgarish ikkinchi admin tasdigʻidan keyin kuchga kiradi",
    guestAccess: { tab: "Mehmonlarga kirish", title: "Mehmonlarga kirish", intro: "Oʻchirilsa, akkauntga kirmagan foydalanuvchi shu klientda hech narsani koʻra olmaydi: bosh sahifa, qidiruv, chartlar, artist, albom, pleylist, trek va erta tinglash sahifalari yopiladi. Faqat kirish va roʻyxatdan oʻtish, parol yoki kodni tiklash hamda huquqiy hujjatlar (oferta, maxfiylik) ochiq qoladi. API ham mehmonga «LOGIN_REQUIRED» qaytaradi. Kirgan foydalanuvchilar uchun hech narsa oʻzgarmaydi.", web: "Web sayt", webHint: "zornavo.com — brauzer orqali tinglovchilar", mobile: "Mobil ilova", mobileHint: "iOS va Android ilovasi", statusOpen: "Mehmonlarga ochiq", statusClosed: "Faqat akkaunt bilan", unsaved: "Saqlansa: {status}", switchLabel: "{scope}: mehmonlarga ochiq", seoNote: "Web sayt yopilsa: katalog sahifalari qidiruv tizimlarida indekslanmaydi (noindex, sitemapʼda faqat huquqiy sahifalar qoladi). Ulashilgan havolalar (artist, trek, erta tinglash) avval kirish sahifasini ochadi va kirgandan keyin oʻsha sahifaga qaytaradi; ijtimoiy tarmoqlardagi oldindan koʻrinish (preview) ishlamaydi.", storeNote: "Mobil ilova yopilsa: App Store va Google Play koʻrib chiqishi uchun demo akkaunt (login va kod) ariza izohida koʻrsatilishi shart — Apple kirishsiz koʻrib boʻlmaydigan ilovani demo akkauntsiz rad etishi mumkin. Ilova faqat kirish ekranini koʻrsatadi, havolalar kirgandan keyin ochiladi.", confirmCloseTitle: "{scope}: faqat akkaunt bilan?", confirmCloseBody: "Mehmonlar {scope} orqali hech narsani koʻra olmaydi — faqat kirish va huquqiy sahifalar ochiq qoladi. Saqlangach oʻzgarish ikkinchi admin tasdigʻidan keyin kuchga kiradi.", confirmOpenTitle: "{scope}: mehmonlarga ochilsinmi?", confirmOpenBody: "Akkauntga kirmagan foydalanuvchilar ham {scope} orqali katalogni koʻra oladi. Saqlangach oʻzgarish ikkinchi admin tasdigʻidan keyin kuchga kiradi.", confirmClose: "Ha, yopilsin", confirmOpen: "Ha, ochilsin" },
  },
  admins: { title: 'Adminlar', subtitle: 'Admin akkauntlari va ularning rollari', invite: "Admin qoʻshish", invited: 'Taklif yuborildi', totp: '2FA', disable: "Faolsizlantirish", disabled: 'Akkaunt faolsizlantirildi' },
  rolesPage: {
    title: 'Rollar va ruxsatlar', subtitle: 'Maxsus rol yarating va ruxsatlar matritsasini tahrirlang', newRole: 'Yangi rol', roleName: 'Rol nomi', builtin: 'Tizim roli', permission: 'Ruxsat',
    saved: "Soʻrov yaratildi: oʻzgarish ikkinchi admin tasdigʻidan keyin kuchga kiradi", changes: "{count} ta oʻzgarish", members: "{count} aʼzo",
  },
  approvals: {
    title: "Toʻrt koʻz tasdiqlari", subtitle: "Muhim amallar ikkinchi admin tomonidan tasdiqlanadi", approve: 'Tasdiqlash', reject: 'Rad etish', approvedMsg: "Soʻrov tasdiqlandi", rejectedMsg: "Soʻrov rad etildi",
    own: "Oʻzingizniki", actions: { payouts_request: "Pul yechish soʻrovini tasdiqlash", roles_permissions: "Rolga ruxsat qoʻshish", staff_mfa_reset: 'Xodim 2FA tiklash', takedown_restore: 'Shikoyatdan keyin tiklash', roles_grant: 'Rol berish', royalties_approve: 'Royaltini tasdiqlash', payouts_export: "Toʻlov eksporti", settings_update: 'Sozlamalarni oʻzgartirish', admins_create: "Admin qoʻshish", integrations_update: "Integratsiya kalitlarini oʻzgartirish", ip_allowlist_update: "IP roʻyxatini oʻzgartirish", admins_deactivate_super: "Super adminni oʻchirish" },
  },
  logins: { title: 'Kirishlar tarixi', subtitle: 'Admin akkauntlariga kirish urinishlari', success: 'Muvaffaqiyatli', failedLogin: 'Muvaffaqiyatsiz', location: 'Joylashuv' },
  ip: { title: 'IP ruxsat roʻyxati', subtitle: "Admin panelga faqat shu manzillardan kirish mumkin (CIDR)", add: "Manzil qoʻshish", cidr: 'CIDR', cidrHint: 'Masalan: 213.230.64.0/24', invalid: "CIDR formati notoʻgʻri", label: 'Izoh', added: "Soʻrov yaratildi — ikkinchi admin tasdiqlashi kerak", removed: "Oʻchirish soʻrovi yaratildi", currentIp: 'Sizning IP: {ip}', enforce: "Roʻyxatni majburiy qilish" },
  audit: { title: 'Audit jurnali', subtitle: "Adminlar va tizimning barcha muhim harakatlari", exportCsv: 'CSV eksport', details: 'Tafsilotlar', since: 'Davr' },
  xFinance: financeUz,
  xOps: opsUz,
  xGaps: gapsUz,
  xSecurity: securityUz,
  xReports: reportsUz,
  xRoyalty: royaltyUz,
  xPayouts: payoutRequestsUz,
  xBootstrap: bootstrapUz,
  xOqim: oqimUz,
  xPresale: presaleUz,
  integrations: {
    title: 'Integratsiyalar', subtitle: "Uchinchi tomon xizmatlari kalitlari: SMS, toʻlov, kirish, pochta, push. Faqat super admin.",
    vaultNote: "Qiymatlar shifrlangan holda saqlanadi va hech qachon qayta koʻrsatilmaydi. Har bir oʻzgarish qayta tasdiqlash talab qiladi va audit jurnaliga yoziladi.",
    serverNote: "Bu qiymatlar konteynerlar ishga tushishida kerak — faqat server (env/sops) orqali oʻzgartiriladi. Bu yerda faqat holati koʻrsatiladi.",
    categories: { sms: 'SMS provayderlar', payments: "Toʻlov tizimlari", auth: 'Kirish (OAuth)', messaging: 'Telegram', email: 'Elektron pochta', push: 'Push bildirishnomalar', security: 'Bot himoyasi', storage: 'Saqlash (server)', infra: 'Infratuzilma (server)' },
    names: {
      sms_eskiz: 'Eskiz.uz', sms_playmobile: 'Play Mobile', sms_onlinegroup: 'OnlineGroup SMS', payments_payme: 'Payme', payments_click: 'Click', payments_uzum: 'Uzum Bank',
      payments_card: "Xalqaro kartalar", auth_google: 'Google bilan kirish', auth_apple: 'Apple bilan kirish', messaging_telegram: 'Telegram bot', email_smtp: 'SMTP pochta',
      push_expo: 'Expo push', security_turnstile: 'Cloudflare Turnstile', storage_media: 'Media ombori (R2/S3)', storage_backups: 'Zaxira nusxalar (R2)', infra_database: "Maʼlumotlar bazasi va Redis", infra_keys: 'Shifrlash va token kalitlari',
    },
    descriptions: {
      sms_eskiz: 'OTP va xabarlar uchun asosiy SMS shlyuz', sms_playmobile: 'Zaxira SMS shlyuz', sms_onlinegroup: 'Android SIM shlyuz, yetkazish webhook bilan', payments_payme: "Payme Merchant API (toʻrt koʻz)",
      payments_click: "Click SHOP API (toʻrt koʻz)", payments_uzum: "Uzum Bank toʻlovlari (toʻrt koʻz)", payments_card: "Visa/Mastercard — Octo (toʻrt koʻz)", auth_google: 'Web, iOS va Android client ID',
      auth_apple: 'Sign in with Apple (ES256 kalit)', messaging_telegram: 'Telegram orqali kirish va xabarlar', email_smtp: 'Tizim xatlari (tasdiqlash, kvitansiya)', push_expo: 'Mobil push yuborish tokeni',
      security_turnstile: 'Captcha (site key ochiq, secret yopiq)', storage_media: 'Ilova media fayllari', storage_backups: 'Kunlik DB va media zaxirasi', infra_database: 'PostgreSQL va Redis ulanishi', infra_keys: 'JWT, OTP, maydon shifrlash, CDN imzo',
    },
    fields: {
      email: 'Email', password: 'Parol', from: 'Yuboruvchi nomi', apiUrl: 'API manzili', login: 'Login', originator: 'Originator', apiKey: 'API kalit', webhookSecret: 'Webhook maxfiy kaliti',
      webhookIps: "Webhook IP manzillari (vergul bilan)", baseUrl: 'API manzili', merchantId: 'Merchant ID', key: 'Kalit (prod)', testKey: 'Test kaliti', serviceId: 'Service ID', secretKey: 'Maxfiy kalit',
      merchantUserId: 'Merchant user ID', shopId: 'Shop ID', secret: 'Maxfiy kalit', uniqueKey: 'Callback imzo kaliti (unique key)', webhookLogin: 'Webhook login', webhookPassword: 'Webhook paroli', hmacSecret: 'HMAC kaliti (X-Signature)', terminalId: 'Terminal ID', provider: 'Provayder', publishableKey: 'Ochiq kalit (publishable)', webClientId: 'Web client ID', iosClientId: 'iOS client ID',
      androidClientId: 'Android client ID', clientSecret: 'Client secret', teamId: 'Team ID', keyId: 'Key ID', privateKey: 'Maxfiy kalit (.p8)', botName: 'Bot nomi', botToken: 'Bot tokeni',
      host: 'Server (host)', port: 'Port', user: 'Foydalanuvchi', accessToken: 'Kirish tokeni', siteKey: 'Site key', endpoint: 'Endpoint', bucket: 'Bucket', accessKeyId: 'Access key ID',
      secretAccessKey: 'Secret access key', databaseUrl: 'DATABASE_URL', redisUrl: 'REDIS_URL', jwtAccessSecret: 'JWT access kaliti', jwtRefreshSecret: 'JWT refresh kaliti', otpSecret: 'OTP kaliti',
      fieldEncryptionKeys: 'Maydon shifrlash kalitlari', cdnSigningSecret: 'CDN imzo kaliti',
    },
    chips: { configured: 'Sozlangan', notConfigured: 'Sozlanmagan', env: 'Env', db: 'Seyf', mixed: 'Seyf + env', testOk: 'Test OK', testFailed: 'Test xato', readOnly: 'Server orqali', fourEyes: "Toʻrt koʻz", pending: 'Tasdiq kutilmoqda' },
    source: { db: 'Seyfda', env: 'Server env', default: 'Standart', none: "Yoʻq" },
    edit: 'Sozlash', view: "Koʻrish", test: 'Tekshirish', testing: 'Tekshirilmoqda…', history: "Oʻzgarishlar tarixi", noHistory: "Hali oʻzgarish yoʻq",
    save: 'Saqlash', saveForApproval: "Tasdiqlashga yuborish", saved: 'Kalitlar saqlandi', sentForApproval: "Soʻrov yaratildi — boshqa super admin tasdiqlagach kuchga kiradi",
    showOnce: "Diqqat: saqlangandan keyin maxfiy qiymatlar qayta koʻrsatilmaydi. Asl nusxasini xavfsiz parol menejerida saqlang.",
    keepPlaceholder: "Sozlangan — oʻzgartirmaslik uchun boʻsh qoldiring", emptyPlaceholder: 'Kiritilmagan', last4: '…{last4}',
    clear: "Seyfdan oʻchirish", clearHint: "Seyfdagi qiymat oʻchiriladi, server env qiymati (boʻlsa) ishlatiladi", show: "Koʻrsatish", hide: 'Yashirish',
    reason: "Sabab (tasdiqlovchi uchun)", reasonPlaceholder: "Masalan: prod kalitlarini almashtirish", fourEyesNote: "Toʻlov kalitlari: oʻzgarish boshqa super admin tasdigʻidan keyin qoʻllanadi.",
    pendingNote: "Tasdiq kutilayotgan soʻrov bor ({date}). Yangi oʻzgarish uchun avval uni hal qiling.", updatedAt: "Yangilangan: {date}", lastTest: 'Oxirgi tekshiruv: {date}', noChanges: "Oʻzgarish kiritilmadi",
    required: 'majburiy', invalidField: "Qiymat notoʻgʻri", fieldStatus: 'Holat: {source}',
    errors: { INTEGRATION_APPROVAL_PENDING: "Bu integratsiya uchun tasdiq kutilayotgan soʻrov bor", IP_NOT_ALLOWED: "Bu IP manzildan integratsiyalarni boshqarish taqiqlangan", INTEGRATION_READ_ONLY: 'Bu integratsiya faqat server orqali sozlanadi', INVALID_INTEGRATION_VALUE: "Baʼzi qiymatlar notoʻgʻri", generic: "Saqlab boʻlmadi" },
    testCodes: { OK: 'Ulanish muvaffaqiyatli', NOT_CONFIGURED: 'Majburiy maydonlar toʻldirilmagan', NOT_SUPPORTED: "Bu provayder uchun avtomatik tekshiruv yoʻq", INVALID_CONFIG: "Sozlama formati notoʻgʻri", AUTH_FAILED: 'Provayder kalitni rad etdi', TIMEOUT: 'Provayder javob bermadi (timeout)', NETWORK_ERROR: "Provayderga ulanib boʻlmadi", UPSTREAM_ERROR: 'Provayder xato qaytardi' },
    actions: { 'integrations.update': "Kalitlar oʻzgartirildi", 'integrations.update.requested': "Oʻzgartirish soʻraldi", 'integrations.test': 'Ulanish tekshirildi' },
    by: '{user} · {date}',
  },
};

export type AdminMessages = typeof uz;
