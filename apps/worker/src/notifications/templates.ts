import { brand, colors } from '@zornavo/brand';
import { LOCALES, type Locale } from '@zornavo/shared';

/**
 * Bildirishnoma matnlari (push, email, SMS) — 4 tilda. Kalit = `notifications.titleKey`; `{param}` o'rniga
 * `notifications.params` qiymatlari qo'yiladi. Ilova ichidagi inbox o'z i18n fayllaridan (shu kalitlar bilan)
 * ko'rsatadi; bu yerda — ilovadan tashqari kanallar uchun.
 */
type Text = { title: string; body: string };
export type TemplateSet = Record<Locale, Text>;

export const TEMPLATES: Record<string, TemplateSet> = {
  'notifications.new_release': {
    'uz-Latn': { title: '{artist}: yangi reliz', body: '«{title}» Zornavo\'da chiqdi. Hozir tinglang!' },
    'uz-Cyrl': { title: '{artist}: янги релиз', body: '«{title}» Zornavo\'да чиқди. Ҳозир тингланг!' },
    ru: { title: '{artist}: новый релиз', body: '«{title}» уже на Zornavo. Слушайте сейчас!' },
    en: { title: '{artist}: new release', body: '"{title}" is out now on Zornavo. Listen now!' },
  },
  'notifications.new_follower': {
    'uz-Latn': { title: 'Yangi obunachi', body: 'Sizga yangi obunachi qo\'shildi.' },
    'uz-Cyrl': { title: 'Янги обуначи', body: 'Сизга янги обуначи қўшилди.' },
    ru: { title: 'Новый подписчик', body: 'У вас новый подписчик.' },
    en: { title: 'New follower', body: 'You have a new follower.' },
  },
  'notifications.comment_reply': {
    'uz-Latn': { title: 'Izohingizga javob', body: '«{title}» ostidagi izohingizga javob yozishdi.' },
    'uz-Cyrl': { title: 'Изоҳингизга жавоб', body: '«{title}» остидаги изоҳингизга жавоб ёзишди.' },
    ru: { title: 'Ответ на комментарий', body: 'На ваш комментарий к «{title}» ответили.' },
    en: { title: 'Reply to your comment', body: 'Someone replied to your comment on "{title}".' },
  },
  'notifications.comment_like': {
    'uz-Latn': { title: 'Izohingiz yoqdi', body: '«{title}» ostidagi izohingiz kimgadir yoqdi.' },
    'uz-Cyrl': { title: 'Изоҳингиз ёқди', body: '«{title}» остидаги изоҳингиз кимгадир ёқди.' },
    ru: { title: 'Ваш комментарий понравился', body: 'Ваш комментарий к «{title}» понравился.' },
    en: { title: 'Your comment was liked', body: 'Someone liked your comment on "{title}".' },
  },
  'notifications.moderation_approved': {
    'uz-Latn': { title: 'Moderatsiyadan o\'tdi', body: '«{title}» tasdiqlandi.' },
    'uz-Cyrl': { title: 'Модерациядан ўтди', body: '«{title}» тасдиқланди.' },
    ru: { title: 'Модерация пройдена', body: '«{title}» одобрен.' },
    en: { title: 'Approved', body: '"{title}" has been approved.' },
  },
  'notifications.moderation_rejected': {
    'uz-Latn': { title: 'Moderatsiya natijasi', body: '«{title}» rad etildi. Tafsilotlar kabinetda.' },
    'uz-Cyrl': { title: 'Модерация натижаси', body: '«{title}» рад этилди. Тафсилотлар кабинетда.' },
    ru: { title: 'Результат модерации', body: '«{title}» отклонён. Подробности в кабинете.' },
    en: { title: 'Moderation result', body: '"{title}" was rejected. See details in your dashboard.' },
  },
  'notifications.contract_required': {
    'uz-Latn': { title: 'Shartnomani imzolang', body: 'Davom etish uchun yangi shartnoma versiyasini imzolang.' },
    'uz-Cyrl': { title: 'Шартномани имзоланг', body: 'Давом этиш учун янги шартнома версиясини имзоланг.' },
    ru: { title: 'Подпишите договор', body: 'Чтобы продолжить, подпишите новую версию договора.' },
    en: { title: 'Please sign the contract', body: 'Sign the new contract version to continue.' },
  },
  'notifications.label_invitation': {
    'uz-Latn': { title: 'Leybldan taklif', body: '«{label}» sizni taklif qildi.' },
    'uz-Cyrl': { title: 'Лейблдан таклиф', body: '«{label}» сизни таклиф қилди.' },
    ru: { title: 'Приглашение от лейбла', body: '«{label}» приглашает вас.' },
    en: { title: 'Label invitation', body: '"{label}" has invited you.' },
  },
  'notifications.subscription_renewed': {
    'uz-Latn': { title: 'Obuna yangilandi', body: 'Premium obunangiz {date} gacha uzaytirildi.' },
    'uz-Cyrl': { title: 'Обуна янгиланди', body: 'Premium обунангиз {date} гача узайтирилди.' },
    ru: { title: 'Подписка продлена', body: 'Ваша подписка Premium продлена до {date}.' },
    en: { title: 'Subscription renewed', body: 'Your Premium subscription is renewed until {date}.' },
  },
  'notifications.subscription_expiring': {
    'uz-Latn': { title: 'Obuna tugamoqda', body: 'Premium obunangiz {date} kuni tugaydi.' },
    'uz-Cyrl': { title: 'Обуна тугамоқда', body: 'Premium обунангиз {date} куни тугайди.' },
    ru: { title: 'Подписка заканчивается', body: 'Ваша подписка Premium закончится {date}.' },
    en: { title: 'Subscription ending soon', body: 'Your Premium subscription ends on {date}.' },
  },
  'notifications.subscription_expired': {
    'uz-Latn': { title: 'Obuna tugadi', body: 'Premium obunangiz tugadi. Qayta yoqish uchun ilovaga kiring.' },
    'uz-Cyrl': { title: 'Обуна тугади', body: 'Premium обунангиз тугади. Қайта ёқиш учун иловага киринг.' },
    ru: { title: 'Подписка закончилась', body: 'Подписка Premium закончилась. Откройте приложение, чтобы продлить.' },
    en: { title: 'Subscription ended', body: 'Your Premium subscription has ended. Open the app to renew.' },
  },
  'notifications.payment_succeeded': {
    'uz-Latn': { title: 'To\'lov qabul qilindi', body: '{amount} so\'m to\'lov muvaffaqiyatli.' },
    'uz-Cyrl': { title: 'Тўлов қабул қилинди', body: '{amount} сўм тўлов муваффақиятли.' },
    ru: { title: 'Платёж принят', body: 'Платёж на {amount} сум прошёл успешно.' },
    en: { title: 'Payment received', body: 'Your payment of {amount} UZS was successful.' },
  },
  'notifications.payment_failed': {
    'uz-Latn': { title: 'To\'lov o\'tmadi', body: 'Obuna to\'lovi amalga oshmadi. Kartangizni tekshiring.' },
    'uz-Cyrl': { title: 'Тўлов ўтмади', body: 'Обуна тўлови амалга ошмади. Картангизни текширинг.' },
    ru: { title: 'Платёж не прошёл', body: 'Не удалось списать оплату подписки. Проверьте карту.' },
    en: { title: 'Payment failed', body: 'We could not charge your subscription. Please check your card.' },
  },
  'notifications.payout_sent': {
    'uz-Latn': { title: 'To\'lov yuborildi', body: '{amount} so\'m hisobingizga yuborildi.' },
    'uz-Cyrl': { title: 'Тўлов юборилди', body: '{amount} сўм ҳисобингизга юборилди.' },
    ru: { title: 'Выплата отправлена', body: '{amount} сум отправлены на ваш счёт.' },
    en: { title: 'Payout sent', body: '{amount} UZS has been sent to your account.' },
  },
  'notifications.royalty_statement': {
    'uz-Latn': { title: 'Royalti hisoboti tayyor', body: '{period} davri uchun hisobot kabinetda.' },
    'uz-Cyrl': { title: 'Роялти ҳисоботи тайёр', body: '{period} даври учун ҳисобот кабинетда.' },
    ru: { title: 'Отчёт по роялти готов', body: 'Отчёт за {period} доступен в кабинете.' },
    en: { title: 'Royalty statement ready', body: 'Your statement for {period} is available in your dashboard.' },
  },
  'notifications.support_reply': {
    'uz-Latn': { title: 'Qo\'llab-quvvatlash javobi', body: 'Murojaatingizga javob berildi.' },
    'uz-Cyrl': { title: 'Қўллаб-қувватлаш жавоби', body: 'Мурожаатингизга жавоб берилди.' },
    ru: { title: 'Ответ поддержки', body: 'На ваше обращение ответили.' },
    en: { title: 'Support reply', body: 'Your support request has a new reply.' },
  },
  'notifications.data_export_ready': {
    'uz-Latn': { title: 'Ma\'lumotlaringiz tayyor', body: 'Shaxsiy ma\'lumotlaringiz arxivi tayyor. Havola {days} kun amal qiladi: {link}' },
    'uz-Cyrl': { title: 'Маълумотларингиз тайёр', body: 'Шахсий маълумотларингиз архиви тайёр. Ҳавола {days} кун амал қилади: {link}' },
    ru: { title: 'Ваши данные готовы', body: 'Архив ваших персональных данных готов. Ссылка действует {days} дн.: {link}' },
    en: { title: 'Your data is ready', body: 'Your personal data archive is ready. The link is valid for {days} days: {link}' },
  },
  'notifications.account_deleted': {
    'uz-Latn': { title: 'Akkaunt o\'chirildi', body: 'So\'rovingiz bo\'yicha Zornavo akkauntingiz o\'chirildi.' },
    'uz-Cyrl': { title: 'Аккаунт ўчирилди', body: 'Сўровингиз бўйича Zornavo аккаунтингиз ўчирилди.' },
    ru: { title: 'Аккаунт удалён', body: 'По вашему запросу аккаунт Zornavo удалён.' },
    en: { title: 'Account deleted', body: 'Your Zornavo account has been deleted as requested.' },
  },
  'notifications.campaign': {
    'uz-Latn': { title: '{title}', body: '{body}' },
    'uz-Cyrl': { title: '{title}', body: '{body}' },
    ru: { title: '{title}', body: '{body}' },
    en: { title: '{title}', body: '{body}' },
  },
  'notifications.system': {
    'uz-Latn': { title: 'Zornavo', body: 'Sizda yangi xabar bor.' },
    'uz-Cyrl': { title: 'Zornavo', body: 'Сизда янги хабар бор.' },
    ru: { title: 'Zornavo', body: 'У вас новое сообщение.' },
    en: { title: 'Zornavo', body: 'You have a new message.' },
  },
};

const EMAIL_FOOTER: Record<Locale, string> = {
  'uz-Latn': 'Bu xat Zornavo tomonidan avtomatik yuborildi. Bildirishnoma sozlamalarini ilovada o\'zgartirishingiz mumkin.',
  'uz-Cyrl': 'Бу хат Zornavo томонидан автоматик юборилди. Билдиришнома созламаларини иловада ўзгартиришингиз мумкин.',
  ru: 'Это письмо отправлено Zornavo автоматически. Настройки уведомлений можно изменить в приложении.',
  en: 'This email was sent automatically by Zornavo. You can change notification settings in the app.',
};

const OPEN_APP: Record<Locale, string> = { 'uz-Latn': 'Ochish', 'uz-Cyrl': 'Очиш', ru: 'Открыть', en: 'Open' };

export function normalizeLocale(l: string | null | undefined): Locale {
  return (LOCALES as readonly string[]).includes(l ?? '') ? (l as Locale) : 'uz-Latn';
}

export function interpolate(tpl: string, params: Record<string, unknown> | null | undefined): string {
  return tpl.replace(/\{(\w+)\}/g, (_m, k: string) => {
    const v = params?.[k];
    return v === undefined || v === null ? '' : String(v).slice(0, 300);
  });
}

/** Matn (push/SMS): noma'lum kalit — umumiy "system" matni. */
export function renderText(titleKey: string, locale: string | null | undefined, params?: Record<string, unknown> | null): Text {
  const set = TEMPLATES[titleKey] ?? TEMPLATES['notifications.system'];
  const t = set[normalizeLocale(locale)];
  return { title: interpolate(t.title, params).slice(0, 120), body: interpolate(t.body, params).slice(0, 1000) };
}

const HTML_ESCAPE: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => HTML_ESCAPE[c]);

/**
 * Email (HTML + matn). Barcha qiymatlar escape qilinadi — foydalanuvchi matni HTML sifatida talqin qilinmaydi.
 * Havola faqat https/http (yoki ilova ichidagi yo'l — sayt manziliga qo'shiladi).
 */
export function renderEmail(
  titleKey: string,
  locale: string | null | undefined,
  params: Record<string, unknown> | null | undefined,
  link: string | null,
): { subject: string; text: string; html: string } {
  const loc = normalizeLocale(locale);
  const { title, body } = renderText(titleKey, loc, params);
  const safeLink = link && /^https?:\/\//i.test(link) ? link : null;
  const text = [title, '', body, ...(safeLink ? ['', safeLink] : []), '', '—', EMAIL_FOOTER[loc]].join('\n');
  const button = safeLink
    ? `<p style="margin:24px 0"><a href="${escapeHtml(safeLink)}" style="background:${colors.accent.DEFAULT};color:${colors.accent.onAccent};padding:12px 20px;border-radius:12px;text-decoration:none;font-weight:600">${escapeHtml(OPEN_APP[loc])}</a></p>`
    : '';
  const html = `<!doctype html><html lang="${loc}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:${colors.bg.primary};color:${colors.text.primary};font-family:Inter,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:${colors.bg.secondary};border-radius:16px;padding:32px">
<tr><td><div style="color:${colors.accent.DEFAULT};font-weight:900;font-size:22px;letter-spacing:.5px">${escapeHtml(brand.name)}</div>
<h1 style="font-size:20px;margin:24px 0 8px">${escapeHtml(title)}</h1>
<p style="font-size:15px;line-height:1.6;color:${colors.text.secondary};white-space:pre-line">${escapeHtml(body)}</p>${button}
<p style="font-size:12px;color:${colors.text.muted};margin-top:32px">${escapeHtml(EMAIL_FOOTER[loc])}</p></td></tr></table></td></tr></table></body></html>`;
  return { subject: title, text, html };
}
