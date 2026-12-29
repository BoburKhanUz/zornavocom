import { LOCALES, type Locale } from '@zornavo/shared';

/** Bot matnlari (4 til). `{…}` o'rniga qo'yiladigan qiymatlar HTML uchun ekranlanadi (`tgEscape`). */
const uzLatn = {
  hello:
    'Assalomu alaykum! Bu ZoʻrNavo boti.\n\nBu yerda kirish kodi va siz obuna boʻlgan artistlarning yangi qoʻshiqlari keladi.',
  askPhone: 'Kirish uchun pastdagi tugma bilan raqamingizni yuboring 👇',
  sharePhone: '📱 Raqamni yuborish',
  notYours: 'Bu sizning raqamingiz emas. Pastdagi «Raqamni yuborish» tugmasini bosing.',
  codeDevice: 'Kirish: {device}',
  codeArtist:
    '«{artist}» sahifasi hisobingizga biriktiriladi. Kodni faqat ZoʻrNavo xodimiga ayting.',
  copy: 'Kodni nusxalash',
  back: 'Kodni ZoʻrNavo sahifasiga yozing. Kod {minutes} daqiqa ishlaydi.',
  expired: 'Bu havola eskirgan. ZoʻrNavo’da «Telegram orqali kirish» tugmasini qayta bosing.',
  tooMany: 'Juda koʻp urinish boʻldi. {minutes} daqiqadan keyin qayta urinib koʻring.',
  phoneSaved: 'Raqamingiz saqlandi. Kirish uchun ZoʻrNavo’da «Telegram orqali kirish» ni bosing.',
  linked: '✅ Tayyor! «{name}» akkaunti ulandi. Bildirishnomalar shu yerga keladi.',
  open: 'ZoʻrNavo’ni ochish',
  settingsTitle: 'Qaysi xabarlar kelsin?',
  notLinked: 'Avval akkauntingizni ulang: ZoʻrNavo’da «Telegram orqali kirish» ni bosing.',
  stopped: 'Akkaunt uzildi, bildirishnomalar endi kelmaydi. Qaytarish: ZoʻrNavo → Sozlamalar.',
  new_release: 'Yangi qoʻshiqlar',
  comment_reply: 'Izohlarga javob',
  subscription: 'Premium',
  payment: 'Toʻlovlar',
  support: 'Yordam xizmati',
  moderation_result: 'Qoʻshiq tekshiruvi',
  payout: 'Pul oʻtkazmalari',
  royalty_statement: 'Daromad hisoboti',
  artist_weekly: 'Haftalik hisobot',
  marketing: 'Aksiya va yangiliklar',
  cmdStart: 'Boshlash',
  cmdSettings: 'Bildirishnomalarni sozlash',
  cmdStop: 'Akkauntni uzish',
};
export type BotTexts = typeof uzLatn;

const uzCyrl: BotTexts = {
  hello:
    'Ассалому алайкум! Бу ZoʻrNavo боти.\n\nБу ерда кириш коди ва сиз обуна бўлган артистларнинг янги қўшиқлари келади.',
  askPhone: 'Кириш учун пастдаги тугма билан рақамингизни юборинг 👇',
  sharePhone: '📱 Рақамни юбориш',
  notYours: 'Бу сизнинг рақамингиз эмас. Пастдаги «Рақамни юбориш» тугмасини босинг.',
  codeDevice: 'Кириш: {device}',
  codeArtist:
    '«{artist}» саҳифаси ҳисобингизга бириктирилади. Кодни фақат ZoʻrNavo ходимига айтинг.',
  copy: 'Кодни нусхалаш',
  back: 'Кодни ZoʻrNavo саҳифасига ёзинг. Код {minutes} дақиқа ишлайди.',
  expired: 'Бу ҳавола эскирган. ZoʻrNavo’да «Telegram орқали кириш» тугмасини қайта босинг.',
  tooMany: 'Жуда кўп уриниш бўлди. {minutes} дақиқадан кейин қайта уриниб кўринг.',
  phoneSaved: 'Рақамингиз сақланди. Кириш учун ZoʻrNavo’да «Telegram орқали кириш» ни босинг.',
  linked: '✅ Тайёр! «{name}» аккаунти уланди. Билдиришномалар шу ерга келади.',
  open: 'ZoʻrNavo’ни очиш',
  settingsTitle: 'Қайси хабарлар келсин?',
  notLinked: 'Аввал аккаунтингизни уланг: ZoʻrNavo’да «Telegram орқали кириш» ни босинг.',
  stopped: 'Аккаунт узилди, билдиришномалар энди келмайди. Қайтариш: ZoʻrNavo → Созламалар.',
  new_release: 'Янги қўшиқлар',
  comment_reply: 'Изоҳларга жавоб',
  subscription: 'Premium',
  payment: 'Тўловлар',
  support: 'Ёрдам хизмати',
  moderation_result: 'Қўшиқ текшируви',
  payout: 'Пул ўтказмалари',
  royalty_statement: 'Даромад ҳисоботи',
  artist_weekly: 'Ҳафталик ҳисобот',
  marketing: 'Акция ва янгиликлар',
  cmdStart: 'Бошлаш',
  cmdSettings: 'Билдиришномаларни созлаш',
  cmdStop: 'Аккаунтни узиш',
};
const ru: BotTexts = {
  hello:
    'Здравствуйте! Это бот ZoʻrNavo.\n\nСюда приходят код для входа и новые песни артистов, на которых вы подписаны.',
  askPhone: 'Чтобы войти, отправьте свой номер кнопкой ниже 👇',
  sharePhone: '📱 Отправить номер',
  notYours: 'Это не ваш номер. Нажмите кнопку «Отправить номер» ниже.',
  codeDevice: 'Вход: {device}',
  codeArtist:
    'Страница «{artist}» будет привязана к вашему аккаунту. Сообщите код только сотруднику ZoʻrNavo.',
  copy: 'Скопировать код',
  back: 'Введите код на странице ZoʻrNavo. Код действует {minutes} мин.',
  expired: 'Ссылка устарела. Нажмите «Войти через Telegram» в ZoʻrNavo ещё раз.',
  tooMany: 'Слишком много попыток. Попробуйте снова через {minutes} мин.',
  phoneSaved: 'Номер сохранён. Чтобы войти, нажмите «Войти через Telegram» в ZoʻrNavo.',
  linked: '✅ Готово! Аккаунт «{name}» подключён. Уведомления будут приходить сюда.',
  open: 'Открыть ZoʻrNavo',
  settingsTitle: 'Какие уведомления присылать?',
  notLinked: 'Сначала подключите аккаунт: нажмите «Войти через Telegram» в ZoʻrNavo.',
  stopped: 'Аккаунт отключён, уведомлений больше не будет. Вернуть: ZoʻrNavo → Настройки.',
  new_release: 'Новые песни',
  comment_reply: 'Ответы на комментарии',
  subscription: 'Premium',
  payment: 'Платежи',
  support: 'Поддержка',
  moderation_result: 'Проверка песен',
  payout: 'Выплаты',
  royalty_statement: 'Отчёты о доходе',
  artist_weekly: 'Отчёт за неделю',
  marketing: 'Акции и новости',
  cmdStart: 'Начать',
  cmdSettings: 'Настроить уведомления',
  cmdStop: 'Отключить аккаунт',
};
const en: BotTexts = {
  hello:
    'Hi! This is the ZoʻrNavo bot.\n\nYou’ll get your sign-in code here, plus new songs from artists you follow.',
  askPhone: 'To sign in, share your number with the button below 👇',
  sharePhone: '📱 Share my number',
  notYours: 'That isn’t your number. Tap the “Share my number” button below.',
  codeDevice: 'Sign-in: {device}',
  codeArtist:
    'The “{artist}” page will be linked to your account. Give the code only to ZoʻrNavo staff.',
  copy: 'Copy code',
  back: 'Enter the code on the ZoʻrNavo page. It works for {minutes} min.',
  expired: 'This link has expired. Tap “Sign in with Telegram” in ZoʻrNavo again.',
  tooMany: 'Too many attempts. Try again in {minutes} min.',
  phoneSaved: 'Your number is saved. To sign in, tap “Sign in with Telegram” in ZoʻrNavo.',
  linked: '✅ Done! The “{name}” account is connected. Notifications will arrive here.',
  open: 'Open ZoʻrNavo',
  settingsTitle: 'Which messages do you want?',
  notLinked: 'Connect your account first: tap “Sign in with Telegram” in ZoʻrNavo.',
  stopped: 'Account disconnected, no more notifications. To turn it back on: ZoʻrNavo → Settings.',
  new_release: 'New songs',
  comment_reply: 'Comment replies',
  subscription: 'Premium',
  payment: 'Payments',
  support: 'Support',
  moderation_result: 'Song review',
  payout: 'Payouts',
  royalty_statement: 'Earnings reports',
  artist_weekly: 'Weekly report',
  marketing: 'Offers and news',
  cmdStart: 'Start',
  cmdSettings: 'Notification settings',
  cmdStop: 'Disconnect account',
};

export const BOT_TEXTS: Record<Locale, BotTexts> = {
  'uz-Latn': uzLatn,
  'uz-Cyrl': uzCyrl,
  ru,
  en,
};

/** Akkaunt tili > Telegram tili > o'zbekcha (lotin). */
export function botLocale(saved: string | null | undefined, telegramLang?: string | null): Locale {
  if (saved && (LOCALES as readonly string[]).includes(saved)) return saved as Locale;
  const l = telegramLang?.toLowerCase() ?? '';
  return l.startsWith('ru') ? 'ru' : l.startsWith('en') ? 'en' : 'uz-Latn';
}

export const fill = (s: string, params: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ''));
