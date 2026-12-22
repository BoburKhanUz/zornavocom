import { commonUz } from '@zornavo/panel-ui';
import { financeUz } from './ext/finance';
import { opsUz } from './ext/ops';
import { securityUz } from './ext/security';
import { royaltyUz } from './ext/royalty';

/** Admin panel matnlari — o'zbek (lotin). Kirill avtomatik transliteratsiya qilinadi. */
export const uz = {
  ...commonUz,
  status: {
    ...commonUz.status,
    new: 'Yangi', in_progress: 'Jarayonda', completed: 'Bajarildi', excluded: 'Chiqarilgan', dismissed: 'Asossiz', received: 'Qabul qilindi', content_hidden: 'Kontent yashirilgan',
    disputed: 'E’tiroz bildirilgan', upheld: 'Tasdiqlangan', awaiting_approval: 'Tasdiq kutilmoqda', preview: "Ko'rib chiqish", healthy: 'Sog‘lom', degraded: 'Sekinlashgan', down: 'Ishlamayapti',
    high: 'Yuqori', normal: 'Oddiy', calculated: 'Hisoblangan', calculating: 'Hisoblanmoqda', declined: 'Rad etilgan', accepted: 'Qabul qilingan', superseded: 'Eskirgan', queued: 'Navbatda', sent: 'Yuborilgan', success: 'Muvaffaqiyatli',
  },
  app: { name: 'Zornavo Admin', tagline: 'Platformani boshqarish paneli' },
  roles: { super_admin: 'Super admin', admin: 'Administrator', moderator: 'Moderator', catalog_editor: 'Katalog muharriri', finance: 'Moliya', support: "Qo'llab-quvvatlash", marketing: 'Marketing' },
  nav: {
    groupOverview: 'Umumiy', groupContent: 'Kontent', groupEditorial: 'Muharrirlik', groupPeople: 'Foydalanuvchilar', groupArtists: "San'atkorlar", groupTrust: 'Xavfsizlik va huquq',
    groupMoney: 'Moliya', groupGrowth: 'Marketing', groupOps: 'Tizim', groupSecurity: 'Admin xavfsizligi',
    dashboard: 'Bosh sahifa', analytics: 'Analitika', moderation: 'Moderatsiya', catalog: 'Katalog', import: 'Ommaviy import', duplicates: 'Dublikatlar', history: 'Tahrirlar tarixi',
    home: 'Bosh sahifa tuzilmasi', playlists: 'Muharrir pleylistlari', premieres: 'Premyeralar', banners: 'Bannerlar', pages: 'Statik sahifalar', translations: 'Tarjimalar',
    users: 'Foydalanuvchilar', support: "Qo'llab-quvvatlash", privacy: "Ma'lumot so'rovlari", artists: "San'atkor va leybllar", contracts: 'Shartnomalar', fraud: 'Firibgarlik',
    copyright: 'Mualliflik huquqi', plans: 'Tariflar', payments: "To'lovlar", royalties: 'Royalti', finance: 'Moliya paneli', ads: 'Reklama', notifications: 'Bildirishnomalar',
    health: 'Tizim holati', flags: 'Funksiya bayroqlari', settings: 'Sozlamalar', admins: 'Adminlar', roles: 'Rollar va ruxsatlar', approvals: 'To‘rt ko‘z tasdiqlari',
    logins: 'Kirishlar tarixi', ip: 'IP ruxsat ro‘yxati', audit: 'Audit jurnali',
  },
  login: {
    enrolStart: "Birinchi kirish: 2FA ni sozlash", enrolTokenLabel: 'Enrolment tokeni', enrolTokenHint: "Bosh admin sizga shaxsan bergan bir martalik token (24 soat amal qiladi).", enrolContinue: 'Davom etish',
    secretLabel: "QR skanerlanmasa, kalitni qo'lda kiriting", recoveryTitle: 'Zaxira kodlarni saqlang', recoveryBody: "Bu kodlar faqat hozir ko'rsatiladi. Ularni xavfsiz joyda saqlang.", enrolDone: "2FA yoqildi. Kirish uchun ilovadagi keyingi kodni kiriting.",
    errEnrolRequired: "2FA ni yoqish uchun bosh admin bergan enrolment tokeni kerak.", errEnrolInvalid: "Enrolment tokeni noto'g'ri yoki muddati tugagan.", errAlreadyEnabled: "Bu akkauntda 2FA allaqachon yoqilgan — ilovadagi kodni kiriting.",
    title: 'Admin panelga kirish', subtitle: 'Faqat Zornavo xodimlari uchun. Barcha harakatlar audit jurnaliga yoziladi.', totpTitle: 'Ikki bosqichli tasdiqlash',
    totpBody: 'Autentifikator ilovasidagi 6 xonali kodni kiriting.', totpSetupTitle: '2FA ni sozlang', totpSetupBody: "Admin panelda 2FA majburiy. QR kodni autentifikator ilovasida skanerlang va kodni kiriting.",
    useBackup: 'Zaxira kod bilan kirish', backupCode: 'Zaxira kod', mockHint: 'Namuna rejim: istalgan email/parol, 2FA kodi — {code}', persona: 'Rol (namuna)', back: 'Boshqa akkaunt',
    forbidden: "Bu akkauntda admin huquqi yo'q", locked: "Juda ko'p urinish. 15 daqiqadan keyin qayta urinib ko'ring.",
  },
  session: {
    impersonating: '{name} sifatida ko‘ryapsiz — faqat o‘qish rejimi. Barcha harakatlar audit jurnaliga yozilmoqda.', exitImpersonation: 'Chiqish', forbiddenTitle: "Bu bo'limga ruxsat yo'q",
    forbiddenBody: "Rolingiz bu bo'limni ko'rishga ruxsat bermaydi. Kerak bo'lsa, super admin bilan bog'laning.", toDashboard: 'Bosh sahifaga', apiNote: "Ruxsatlar API tomonida ham tekshiriladi.",
    signedInAs: '{name} · {role}',
  },
  cols: {
    name: 'Nomi', title: 'Sarlavha', artist: "San'atkor", user: 'Foydalanuvchi', email: 'Email', phone: 'Telefon', status: 'Holati', type: 'Turi', date: 'Sana', created: 'Yaratilgan',
    updated: 'Yangilangan', amount: 'Summa', provider: 'Provayder', plan: 'Tarif', country: 'Davlat', region: 'Viloyat', role: 'Rol', roles: 'Rollar', tracks: 'Treklar', streams: 'Tinglashlar',
    listeners: 'Tinglovchilar', followers: 'Obunachilar', priority: 'Muhimlik', reason: 'Sabab', subject: 'Mavzu', assignee: "Mas'ul", version: 'Versiya', signatures: 'Imzolar',
    price: 'Narx', trial: 'Sinov kunlari', code: 'Kod', discount: 'Chegirma', used: 'Ishlatilgan', validUntil: 'Amal qiladi', period: 'Davr', impressions: "Ko'rsatishlar", clicks: 'Bosishlar',
    ctr: 'CTR', schedule: 'Jadval', audience: 'Auditoriya', action: 'Amal', target: 'Obyekt', ip: 'IP manzil', device: 'Qurilma', result: 'Natija', admin: 'Admin', key: 'Kalit',
    rollout: 'Ulush', description: 'Tavsif', score: 'Ball', label: 'Leybl', album: 'Albom', genre: 'Janr', duration: 'Davomiyligi', locale: 'Til', slug: 'Manzil', lastLogin: 'Oxirgi kirish',
    registered: "Ro'yxatdan o'tgan", requestedBy: "So'ragan", decidedBy: 'Qaror qilgan', claimant: 'Da’vogar', note: 'Izoh', position: "O'rni", items: 'Elementlar', count: 'Soni', note2: 'Izoh',
  },
  perms: {
    'dashboard.view': "Bosh sahifani ko'rish", 'analytics.view': 'Analitika', 'moderation.review': 'Moderatsiya', 'moderation.takedown': 'Kontentni olib tashlash', 'catalog.read': "Katalogni ko'rish",
    'catalog.write': 'Katalogni tahrirlash', 'catalog.merge': 'Dublikatlarni birlashtirish', 'catalog.import': 'Ommaviy import', 'editorial.manage': 'Muharrirlik', 'cms.manage': 'Sahifalar va tarjimalar',
    'users.read': "Foydalanuvchilarni ko'rish", 'users.block': 'Bloklash va sessiyalarni bekor qilish', 'users.roles': 'Foydalanuvchi rollarini berish', 'users.impersonate': 'Foydalanuvchi sifatida ko‘rish', 'support.manage': "Qo'llab-quvvatlash",
    'privacy.manage': "Ma'lumot so'rovlari", 'partners.manage': "San'atkorlar va leybllar", 'contracts.manage': 'Shartnomalar', 'fraud.review': 'Firibgarlikni tekshirish', 'copyright.manage': 'Mualliflik huquqi',
    'plans.manage': 'Tariflar va promokodlar', 'billing.read': "To'lovlarni ko'rish", 'billing.refund': 'Pulni qaytarish', 'royalty.read': "Royaltini ko'rish", 'royalty.calculate': 'Royalti hisoblash',
    'royalty.approve': 'Royaltini tasdiqlash', 'payouts.execute': "Royalti to'lovlarini amalga oshirish", 'ads.manage': 'Reklama', 'notifications.send': 'Bildirishnoma yuborish', 'settings.manage': 'Platforma sozlamalari',
    'ops.view': "Tizim holatini ko'rish", 'ops.manage': 'Tizimni boshqarish', 'flags.manage': 'Funksiya bayroqlari', 'admins.manage': 'Adminlarni boshqarish', 'roles.manage': 'Admin rollarini boshqarish',
    'security.manage': 'Xavfsizlik sozlamalari', 'audit.read': 'Audit jurnali',
  },
  dashboard: {
    title: 'Bosh sahifa', subtitle: 'Platformaning bugungi holati', realtime: 'Hozir tinglayapti', dau: 'Kunlik faol (DAU)', newUsers: "Yangi ro'yxatdan o'tganlar", streams: 'Tinglashlar (24 soat)',
    queue: 'Moderatsiya navbati', queueCta: "Navbatni ochish", streamsChart: 'Tinglashlar, 30 kun', tasks: 'Sizni kutayotgan ishlar', tasksEmpty: 'Hamma ishlar bajarilgan', systemOk: 'Barcha tizimlar ishlayapti',
    systemIssues: '{count} ta xizmatda muammo', topTracks: 'Bugungi top treklar', pendingApprovals: 'tasdiq kutayotgan so‘rov', openTickets: 'ochiq murojaat', fraudFlags: 'shubhali faollik', takedowns: 'huquq shikoyati',
    applications: "san'atkor arizasi",
  },
  analytics: {
    title: 'Analitika', subtitle: 'Foydalanuvchilar, tinglashlar va qidiruv', realtime: 'Real vaqtda', listenersNow: 'tinglovchi hozir', dau: 'DAU', wau: 'WAU', mau: 'MAU', stickiness: 'DAU/MAU',
    retention: 'Saqlanish kogortalari', retentionHint: "Ro'yxatdan o'tgan haftasi bo'yicha keyingi haftalarda qaytganlar ulushi", cohort: 'Kogorta', week: '{n}-hafta', funnel: "Ro'yxatdan o'tish → birinchi tinglash",
    funnelSteps: { visit: 'Ilovani ochdi', signup: "Ro'yxatdan o'tdi", verify: 'Telefonni tasdiqladi', firstPlay: 'Birinchi tinglash', day7: '7-kuni qaytdi' }, topSearches: "Eng ko'p qidirilgan", zeroSearches: 'Natijasiz qidiruvlar',
    zeroHint: "Katalogda yo'q kontent — sotib olish yoki qo'shish uchun signal", query: "So'rov", geo: "Viloyatlar bo'yicha", platforms: 'Platformalar', usersChart: 'Faol foydalanuvchilar',
  },
  moderation: {
    title: 'Moderatsiya', subtitle: "Yangi kontentni tekshiring. Yorliqlar: A — tasdiqlash, R — rad etish, J/K — keyingi/oldingi, Space — ijro.", approve: 'Tasdiqlash', reject: 'Rad etish',
    approved: 'Tasdiqlandi', rejected: 'Rad etildi', reasonTitle: 'Rad etish sababi', reasonHint: "San'atkor shu sababni ko'radi", note: "Qo'shimcha izoh", notePlaceholder: "San'atkorga nimani tuzatish kerakligini yozing…",
    reasons: {
      low_audio_quality: 'Audio sifati past', cover_low_resolution: 'Muqova sifati past', cover_inappropriate: 'Muqova nomaqbul', metadata_incorrect: "Ma'lumotlar noto'g'ri", copyright_infringement: 'Mualliflik huquqi buzilgan', duplicate: 'Dublikat',
      explicit_not_marked: '18+ belgilanmagan', offensive_content: 'Haqoratli kontent', spam: 'Spam', other: 'Boshqa',
    },
    queueEmpty: "Navbat bo'sh", queueEmptyBody: "Yangi kontent kelganda shu yerda paydo bo'ladi.", diff: "O'zgarishlar", before: 'Oldin', after: 'Keyin', checks: 'Avtomatik tekshiruvlar',
    submittedBy: 'Yuborgan', autoApprove: 'Avto-tasdiqlashga mos', bulkApprove: 'Tanlanganlarni tasdiqlash', bulkReject: 'Tanlanganlarni rad etish', bulkDone: '{count} ta element: {action}',
    types: { track: 'Trek', album: 'Albom', video: 'Video', comment: 'Izoh', profile: 'Profil' }, explicit: '18+', all: 'Hammasi', shortcuts: 'Yorliqlar', noCover: "Muqova yo'q", play: 'Ijro', pause: 'Pauza',
    newField: 'yangi', removed: "o'chirilgan", selectedCount: '{count} ta tanlandi', listLabel: 'Moderatsiya navbati',
  },
  catalog: {
    title: 'Katalog', subtitle: "San'atkorlar, albomlar, treklar va janrlar", tabArtists: "San'atkorlar", tabAlbums: 'Albomlar', tabTracks: 'Treklar', tabGenres: 'Janrlar', addGenre: "Janr qo'shish",
    genreNames: 'Janr nomi 4 tilda', verified: 'Tasdiqlangan', takeDown: 'Olib tashlash', restore: 'Qaytarish', takenDown: 'Olib tashlandi', editHistory: 'Tahrirlar tarixi', genreSaved: 'Janr saqlandi',
    active: 'Faol', hidden: 'Yashirilgan',
  },
  import: {
    title: 'Ommaviy import', subtitle: 'CSV metadata + ZIP audio/muqova arxivi orqali ko‘p relizni bir vaqtda yuklash', step1: 'Fayllar', step2: 'Tekshiruv', step3: 'Import',
    csv: 'Metadata (CSV)', csvHint: 'Ustunlar: release_title, artist, track_title, isrc, genre, language, explicit, release_date, audio_file, cover_file', zip: 'Audio va muqovalar (ZIP)',
    zipHint: 'CSV dagi fayl nomlari ZIP ichidagi fayllarga mos bo‘lishi kerak', template: 'Namuna CSV', validate: 'Tekshirish', report: 'Tekshiruv hisoboti', rows: 'Qatorlar', ok: 'Tayyor',
    warnings: 'Ogohlantirish', errors: 'Xato', row: 'Qator', field: 'Maydon', message: 'Xabar', start: '{count} ta qatorni import qilish', skipErrors: "Xatoli qatorlar o'tkazib yuboriladi",
    issues: { required: "Majburiy maydon bo'sh", isrc_format: "ISRC formati noto'g'ri", isrc_duplicate: 'Bu ISRC {row}-qatorda ham bor', isrc_auto: 'ISRC avtomatik beriladi', boolean: "true/false bo'lishi kerak", date_format: 'Sana YYYY-MM-DD formatida bo‘lsin', audio_ext: 'Faqat WAV, FLAC yoki MP3', not_in_zip: "Fayl ZIP ichida yo'q", image_ext: 'Faqat JPG yoki PNG', no_cover: "Muqova yo'q — reliz muqovasi ishlatiladi" },
    loadSample: 'Namuna bilan sinab ko‘rish', missingColumns: "Majburiy ustunlar yo'q: {cols}",
    importing: 'Import qilinmoqda…', done: 'Import yakunlandi: {count} ta trek moderatsiyaga yuborildi', again: 'Yana import', downloadReport: 'Hisobotni yuklab olish',
  },
  duplicates: {
    title: 'Dublikatlar', subtitle: 'Audio barmoq izi va metadata o‘xshashligi bo‘yicha topilgan nusxalar', similarity: "O'xshashlik", keep: 'Asosiy sifatida qoldirish', merge: 'Birlashtirish',
    notDuplicate: 'Dublikat emas', merged: 'Birlashtirildi: statistika va pleylistlar asosiy yozuvga o‘tkazildi', dismissed: 'Belgilandi: dublikat emas', empty: 'Dublikatlar topilmadi', primary: 'Asosiy',
    fingerprint: 'Audio barmoq izi', mergeConfirm: 'Birlashtirilsinmi?', mergeBody: "Ikkinchi yozuv o'chiriladi, tinglashlar, layklar va pleylistlardagi o'rni asosiy yozuvga o'tadi. Amalni tahrirlar tarixidan qaytarish mumkin.",
  },
  history: {
    title: 'Tahrirlar tarixi', subtitle: "Katalog metadata o'zgarishlari, farqlar va qaytarish", revert: 'Qaytarish', reverted: "O'zgarish qaytarildi", field: 'Maydon', changedBy: "O'zgartirgan",
    revertConfirm: "Bu o'zgarish qaytarilsinmi?", revertBody: 'Qiymat oldingi holatiga qaytadi va yangi tarix yozuvi yaratiladi.',
  },
  home: {
    title: 'Bosh sahifa tuzilmasi', subtitle: "Ilova bosh sahifasidagi bo'limlar tartibi — tillar bo'yicha va jadval bilan", locale: 'Til', addSection: "Bo'lim qo'shish", publish: "E'lon qilish",
    published: "Bosh sahifa yangilandi", visible: "Ko'rinadi", hiddenSection: 'Yashirilgan', scheduleFrom: 'Boshlanishi', scheduleTo: 'Tugashi', always: 'Doimiy', drag: 'Tartibini o‘zgartirish uchun torting',
    preview: "Ilovada ko'rinishi", types: { hero_banner: 'Banner karuseli', premieres: 'Premyeralar', trending: 'Trenddagilar', new_releases: 'Yangi relizlar', recommendations: 'Siz uchun', editorial_playlists: 'Muharrir pleylistlari', charts: 'Chartlar', genres: 'Janrlar', moods: 'Kayfiyatlar', artists: "San'atkorlar", videos: 'Videolar', custom: 'Maxsus bo‘lim' },
    unsaved: "Saqlanmagan o'zgarishlar", sectionTitle: "Bo'lim sarlavhasi",
  },
  playlists: {
    title: 'Muharrir pleylistlari', subtitle: "Pleylist yarating, treklarni torting va e'lon qilishni rejalashtiring", new: 'Yangi pleylist', addTracks: "Trek qo'shish", searchTracks: 'Trek qidiring…',
    publishAt: "E'lon qilish vaqti", publishNow: "Hozir e'lon qilish", schedule: 'Rejalashtirish', scheduled: "{date} da e'lon qilinadi", saved: 'Pleylist saqlandi', emptyTracks: "Treklarni chapdagi qidiruvdan qo'shing",
    totalDuration: '{count} ta trek · {duration}', cover: 'Muqova', description: 'Tavsif', name: 'Nomi',
  },
  premieres: { title: 'Premyeralar va tavsiya etilganlar', subtitle: "Reliz premyerasi va bosh sahifada ko'rsatish jadvali", add: 'Premyera qo‘shish', featured: 'Tavsiya etilgan', premiere: 'Premyera', slot: 'Joy' },
  banners: { title: 'Bannerlar', subtitle: 'Bosh sahifa karuseli uchun bannerlar', add: "Banner qo'shish", link: 'Havola', ctr: 'CTR', saved: 'Banner saqlandi' },
  pages: {
    title: 'Statik sahifalar', subtitle: "Foydalanish shartlari, maxfiylik siyosati va boshqa sahifalar — 4 tilda", new: 'Yangi sahifa', body: 'Matn', bodyHint: "Oddiy matn yoki Markdown. HTML qabul qilinmaydi.",
    published: "E'lon qilingan", draft: 'Qoralama', saved: 'Sahifa saqlandi', missingLocale: '{locale} tarjimasi yo‘q', lastEdited: 'Oxirgi tahrir: {date}',
  },
  translations: {
    title: 'Tarjimalar', subtitle: "Ilova matnlari 4 tilda. Bo'sh maydonlar tarjima kutmoqda.", key: 'Kalit', missingOnly: 'Faqat tarjimasizlar', progress: '{locale}: {percent}%', saved: 'Tarjima saqlandi',
    autoCyrl: "Kirillni lotindan avtomatik to'ldirish", filled: '{count} ta kirill tarjima to‘ldirildi',
  },
  users: {
    title: 'Foydalanuvchilar', subtitle: 'Qidiruv, bloklash, sessiyalar va rollar', searchPlaceholder: 'Ism, telefon, email yoki ID…', block: 'Bloklash', unblock: 'Blokdan chiqarish', ban: 'Bloklash',
    banTitle: '{name} bloklansinmi?', banReason: 'Sabab', banDuration: 'Muddat', durations: { d1: '1 kun', d7: '7 kun', d30: '30 kun', forever: 'Doimiy' }, banned: 'Foydalanuvchi bloklandi', unbanned: 'Blokdan chiqarildi',
    banReasons: { spam: 'Spam', abuse: 'Haqorat / bezovta qilish', fraud: 'Firibgarlik / sun’iy tinglash', copyright: 'Mualliflik huquqi buzilishi', other: 'Boshqa' },
    revokeSessions: 'Barcha sessiyalarni yakunlash', sessionsRevoked: 'Sessiyalar yakunlandi', assignRoles: 'Rollarni o‘zgartirish', rolesUpdated: 'Rollar yangilandi', viewAs: 'Foydalanuvchi sifatida ko‘rish',
    profile: 'Profil', sessions: 'Faol sessiyalar', activity: 'Faollik', listening: "Oxirgi tinglaganlari", subscription: 'Obuna', blockedUntil: '{date} gacha bloklangan', registeredAt: "Ro'yxatdan o'tgan: {date}",
    viewAsTitle: '{name} ilovasi', library: 'Kutubxona', likedTracks: 'Yoqtirgan treklar', playlistsCount: 'Pleylistlar', following: 'Obunalar', readonly: "Faqat o'qish — hech narsani o'zgartirib bo'lmaydi",
  },
  support: {
    title: "Qo'llab-quvvatlash", subtitle: 'Foydalanuvchi murojaatlari', reply: 'Javob yozish', send: 'Yuborish', assignMe: "O'zimga olish", resolve: 'Hal qilindi deb belgilash', resolved: 'Murojaat yopildi',
    replied: 'Javob yuborildi', categories: { feedback: 'Taklif', complaint: 'Shikoyat', payment: "To'lov", account: 'Akkaunt', content: 'Kontent', bug: 'Xatolik' }, empty: 'Murojaat tanlang', templates: 'Tayyor javoblar',
  },
  privacy: { title: "Ma'lumot so'rovlari", subtitle: "Shaxsiy ma'lumotlarni eksport qilish va o'chirish so'rovlari (30 kun ichida)", export: 'Eksport', delete: "O'chirish", process: 'Bajarish', processed: "So'rov bajarildi", due: 'Muddat', deleteConfirm: 'Akkaunt butunlay o‘chirilsinmi?', deleteBody: "Bu amalni qaytarib bo'lmaydi. Moliyaviy yozuvlar qonun bo'yicha anonimlashtirilgan holda saqlanadi." },
  artists: {
    title: "San'atkor va leybllar", subtitle: 'Arizalar, tasdiq belgisi, sahifa da’volari va avto-tasdiqlash', tabApplications: 'Arizalar', tabArtists: "San'atkorlar", tabLabels: 'Leybllar', tabClaims: 'Sahifa da’volari',
    approve: 'Tasdiqlash', reject: 'Rad etish', verify: 'Tasdiq belgisini berish', unverify: 'Tasdiq belgisini olish', autoApprove: 'Avto-tasdiqlash', autoApproveHint: "Ishonchli san'atkor relizlari moderatsiyasiz chiqadi",
    linkUser: "Foydalanuvchiga bog'lash", documents: 'Hujjatlar', applicant: 'Arizachi', kind: 'Turi', artist: "San'atkor", label: 'Leybl', claimTarget: 'Da’vo qilingan sahifa', evidence: 'Dalil',
    approved: 'Tasdiqlandi', rejectedMsg: 'Rad etildi', updated: 'Yangilandi',
  },
  contracts: {
    title: 'Shartnomalar', subtitle: 'Shablonlar, versiyalar va imzolar', tabTemplates: 'Shablonlar', tabSignatures: 'Imzolar', newVersion: 'Yangi versiya', publishVersion: "Versiyani e'lon qilish",
    published: "Yangi versiya e'lon qilindi — san'atkorlardan qayta imzo so'raladi", body: 'Shartnoma matni', changes: "O'zgarishlar izohi", currentVersion: 'Joriy versiya', signedAt: 'Imzolangan', hash: 'Xesh',
    publishConfirm: "Yangi versiya e'lon qilinsinmi?", publishBody: "Barcha faol san'atkor va leybllarga qayta imzolash so'rovi yuboriladi.",
  },
  fraud: {
    title: 'Firibgarlik', subtitle: "Sun'iy tinglashlar va shubhali faollik", score: 'Xavf balli', signals: 'Signallar', exclude: 'Royaltidan chiqarish', dismiss: 'Asossiz', excluded: "Tinglashlar royaltidan chiqarildi",
    dismissedMsg: 'Belgi olib tashlandi', streams: 'Shubhali tinglashlar', signalTypes: { looping: 'Bir trekni takroriy tinglash', ip_cluster: 'Bir IP guruhidan', device_farm: 'Qurilma fermasi', short_plays: 'Juda qisqa tinglashlar', new_accounts_burst: 'Yangi akkauntlar to‘dasi' },
  },
  copyright: {
    title: 'Mualliflik huquqi', subtitle: "Olib tashlash so'rovlari va e'tirozlar", hide: 'Kontentni yashirish', restore: 'Qaytarish', uphold: 'Shikoyatni tasdiqlash', reject: 'Shikoyatni rad etish',
    counter: "E'tiroz", hidden: 'Kontent yashirildi', restored: 'Kontent qaytarildi', workflow: 'Jarayon', steps: { received: 'Qabul qilindi', content_hidden: 'Yashirildi', disputed: "E'tiroz", resolved: 'Hal qilindi' },
  },
  plans: {
    title: 'Tariflar', subtitle: 'Narxlar, sinov muddati va promokodlar', allFree: 'Hamma uchun bepul rejim', allFreeHint: "Yoqilganda barcha Premium imkoniyatlar hamma uchun ochiq, to'lov olinmaydi",
    allFreeOn: 'Bepul rejim yoqildi', allFreeOff: "Bepul rejim o'chirildi", promo: 'Promokodlar', newPromo: 'Yangi promokod', names: { individual: 'Individual', duo: 'Duo', family: 'Oila', student: 'Talaba' },
    members: '{count} kishigacha', perMonth: "so'm / oy", savedPlan: 'Tarif saqlandi', trialDays: 'Sinov kunlari', price: 'Oylik narx', active: 'Faol',
  },
  payments: { title: "To'lovlar", subtitle: "Click, Payme, Uzum va karta to'lovlari (faqat o'qish)", refund: 'Qaytarish', refunded: "Pul qaytarildi", refundConfirm: "{amount} qaytarilsinmi?", refundBody: "Mablag' foydalanuvchining to'lov usuliga qaytariladi. Obuna davr oxirida tugaydi.", total: 'Jami tushum' },
  royalties: {
    title: 'Royalti', subtitle: 'Oylik hisob-kitob: ko‘rib chiqish → ikki kishilik tasdiq → to‘lov', run: 'Hisoblashni boshlash', preview: "Ko'rib chiqish", requestApproval: "Tasdiq so'rash",
    approve: 'Tasdiqlash', approvalNeeded: "Ikkinchi admin tasdig'i kerak", ownRequest: "O'zingiz yaratgan so'rovni tasdiqlay olmaysiz (to'rt ko'z qoidasi)", pool: 'Fond', platformShare: 'Platforma ulushi',
    payable: "To'lanadigan", excludedStreams: 'Chiqarilgan tinglashlar', exportCsv: "To'lov paketini CSV eksport", requested: "Tasdiq so'rovi yuborildi", approved: 'Royalti tasdiqlandi', topPayees: 'Eng katta oluvchilar',
    stage: 'Bosqich', freeNote: "Platforma bepul rejimda — fond 0 so'm, lekin tinglashlar hisobga olinmoqda.",
  },
  finance: { title: 'Moliya paneli', subtitle: "Tushum, obunalar va qaytarishlar", mrr: 'Oylik takroriy tushum (MRR)', arpu: 'ARPU', subs: 'Faol obunalar', churn: 'Ketish (churn)', revenueChart: 'Tushum, 12 oy', byProvider: "To'lov tizimlari", refunds: 'Qaytarishlar' },
  ads: {
    title: 'Reklama', subtitle: 'Banner, video va pleyer muqovasi reklamalari', new: 'Yangi kampaniya', types: { banner: 'Banner', video: 'Video', player_cover: 'Pleyer muqovasi', audio: 'Audio' }, targeting: 'Nishon',
    frequency: 'Chastota', frequencyHint: 'Har {n} ta trekdan keyin', budget: 'Limit', pause: "To'xtatish", resume: 'Davom ettirish', paused: "Kampaniya to'xtatildi", resumed: 'Kampaniya davom etmoqda', saved: 'Kampaniya saqlandi',
    advertiser: 'Reklama beruvchi', start: 'Boshlanishi', end: 'Tugashi', allRegions: 'Barcha viloyatlar', freeOnly: 'Faqat bepul foydalanuvchilarga',
  },
  notifications: {
    title: 'Bildirishnomalar', subtitle: 'Push kampaniyalar va ilova ichidagi xabarlar', compose: 'Yangi xabar', titleField: 'Sarlavha', body: 'Matn', segment: 'Segment', segments: { all: 'Hamma', free: 'Bepul', premium: 'Premium', inactive7: '7 kun faol emas', artists: "San'atkorlar" },
    sendAt: 'Yuborish vaqti', now: 'Hozir', later: 'Rejalashtirish', send: 'Yuborish', scheduled: 'Rejalashtirildi', sentMsg: 'Yuborildi', reach: 'Qamrov', opened: 'Ochilgan', preview: "Telefonda ko'rinishi",
  },
  health: {
    title: 'Tizim holati', subtitle: 'Xizmatlar, navbatlar, transkodlash, SMS va saqlash', services: 'Xizmatlar', queues: 'Navbatlar', waiting: 'Kutmoqda', active: 'Faol', failed: 'Xato', workers: 'Workerlar',
    failedJobs: 'Xato bergan transkodlash vazifalari', retry: 'Qayta urinish', retried: 'Vazifa navbatga qaytarildi', retryAll: 'Hammasini qayta urinish', sms: 'SMS provayderlar', delivery: 'Yetkazish',
    balance: 'Balans', storage: 'Saqlash', storageCost: 'Oylik xarajat', maintenance: 'Texnik ishlar rejimi', maintenanceHint: 'Yoqilganda ilova foydalanuvchilarga xabar ko‘rsatadi', latency: 'Kechikish',
    uptime: 'Ishlash vaqti', error: 'Xato', attempts: 'Urinishlar',
  },
  flags: {
    title: 'Funksiya bayroqlari', subtitle: 'Yangi imkoniyatlarni foiz bo‘yicha va nishonli yoqish', new: 'Yangi bayroq', rollout: 'Ulush', platforms: 'Platformalar', locales: 'Tillar', plans: 'Tariflar',
    saved: 'Bayroq yangilandi', allUsers: 'Hamma', minVersion: 'Minimal ilova versiyasi', forceUpdate: "Majburiy yangilash", forceUpdateHint: 'Eski versiyadagilar ilovani yangilamaguncha foydalana olmaydi',
  },
  settings: {
    sentForApproval: "Tasdiqlashga yuborildi", sentForApprovalBody: "{count} ta sozlama boshqa admin tasdiqlagach kuchga kiradi.", unsupported: "Bu maydonlar hali API'da yo'q va saqlanmadi: {fields}",
    title: 'Sozlamalar', subtitle: 'Platforma qoidalari. O‘zgartirish ikkinchi tasdiq va qayta autentifikatsiya talab qiladi.', tabPlayback: 'Ijro va reklama', tabSms: 'SMS', tabLocales: 'Tillar',
    tabApp: 'Ilova', tabMoney: 'Moliya', skipLimit: "Soatiga o'tkazib yuborish limiti (bepul)", skipLimitHint: '0 — cheksiz', adFrequency: 'Reklama chastotasi', adFrequencyHint: 'Bepul foydalanuvchilarga har N trekdan keyin',
    minPlay: "Tinglash hisoblanadigan minimal vaqt (soniya)", minPlayHint: "Royalti va statistika uchun. Standart — 30 soniya", smsOrder: 'SMS provayderlar tartibi', smsOrderHint: "Birinchisi ishlamasa, keyingisiga o'tadi",
    locales: 'Faol tillar', defaultLocale: 'Standart til', announcement: "E'lon banneri", announcementHint: "Ilova tepasida barcha foydalanuvchilarga ko'rinadi", announcementText: "E'lon matni ({locale})",
    tone: 'Uslub', toneInfo: "Ma'lumot", toneWarning: 'Ogohlantirish', share: 'Platforma ulushi (%)', minPayout: "Minimal to'lov (so'm)", saved: "Sozlamalar saqlandi", saveRequest: "Saqlash",
    unsaved: "Saqlanmagan o'zgarishlar bor", minIos: 'iOS minimal versiya', minAndroid: 'Android minimal versiya', maintenanceMessage: 'Texnik ishlar xabari', fourEyes: "Bu o'zgarish ikkinchi admin tasdig'idan keyin kuchga kiradi",
  },
  admins: { title: 'Adminlar', subtitle: 'Admin akkauntlari va ularning rollari', invite: "Admin qo'shish", invited: 'Taklif yuborildi', totp: '2FA', disable: "Faolsizlantirish", disabled: 'Akkaunt faolsizlantirildi' },
  rolesPage: {
    title: 'Rollar va ruxsatlar', subtitle: 'Maxsus rol yarating va ruxsatlar matritsasini tahrirlang', newRole: 'Yangi rol', roleName: 'Rol nomi', builtin: 'Tizim roli', permission: 'Ruxsat',
    saved: "So'rov yaratildi: o'zgarish ikkinchi admin tasdig'idan keyin kuchga kiradi", changes: "{count} ta o'zgarish", members: "{count} a'zo",
  },
  approvals: {
    title: "To'rt ko'z tasdiqlari", subtitle: "Muhim amallar ikkinchi admin tomonidan tasdiqlanadi", approve: 'Tasdiqlash', reject: 'Rad etish', approvedMsg: "So'rov tasdiqlandi", rejectedMsg: "So'rov rad etildi",
    own: "O'zingizniki", actions: { roles_grant: 'Rol berish', royalties_approve: 'Royaltini tasdiqlash', payouts_export: "To'lov eksporti", settings_update: 'Sozlamalarni o‘zgartirish', admins_create: "Admin qo'shish", ip_allowlist_update: "IP ro'yxatini o'zgartirish" },
  },
  logins: { title: 'Kirishlar tarixi', subtitle: 'Admin akkauntlariga kirish urinishlari', success: 'Muvaffaqiyatli', failedLogin: 'Muvaffaqiyatsiz', location: 'Joylashuv' },
  ip: { title: 'IP ruxsat ro‘yxati', subtitle: "Admin panelga faqat shu manzillardan kirish mumkin (CIDR)", add: "Manzil qo'shish", cidr: 'CIDR', cidrHint: 'Masalan: 213.230.64.0/24', invalid: "CIDR formati noto'g'ri", label: 'Izoh', added: "So'rov yaratildi — ikkinchi admin tasdiqlashi kerak", removed: "O'chirish so'rovi yaratildi", currentIp: 'Sizning IP: {ip}', enforce: "Ro'yxatni majburiy qilish" },
  audit: { title: 'Audit jurnali', subtitle: "Adminlar va tizimning barcha muhim harakatlari", exportCsv: 'CSV eksport', details: 'Tafsilotlar', since: 'Davr' },
  xFinance: financeUz,
  xOps: opsUz,
  xSecurity: securityUz,
  xRoyalty: royaltyUz,
};

export type AdminMessages = typeof uz;
