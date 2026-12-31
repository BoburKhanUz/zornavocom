import { brand, colors } from '@zornavo/brand';
import { formatDate, LOCALES, type Locale } from '@zornavo/shared';

/**
 * Bildirishnoma matnlari (push, email, SMS) — 4 tilda. Kalit = `notifications.titleKey`; `{param}` o'rniga
 * `notifications.params` qiymatlari qo'yiladi. Ilova ichidagi inbox o'z i18n fayllaridan (shu kalitlar bilan)
 * ko'rsatadi; bu yerda — ilovadan tashqari kanallar uchun.
 */
type Text = { title: string; body: string };
export type TemplateSet = Record<Locale, Text>;

export const TEMPLATES: Record<string, TemplateSet> = {
  'notifications.new_release': {
    'uz-Latn': {
      title: '{artist}: yangi reliz',
      body: '«{title}» ZoʻrNavo’da chiqdi. Hozir tinglang!',
    },
    'uz-Cyrl': {
      title: '{artist}: янги релиз',
      body: "«{title}» ZoʻrNavo'да чиқди. Ҳозир тингланг!",
    },
    ru: { title: '{artist}: новый релиз', body: '«{title}» уже на ZoʻrNavo. Слушайте сейчас!' },
    en: { title: '{artist}: new release', body: '"{title}" is out now on ZoʻrNavo. Listen now!' },
  },
  'notifications.new_follower': {
    'uz-Latn': { title: 'Yangi obunachi', body: 'Sizga yangi obunachi qoʻshildi.' },
    'uz-Cyrl': { title: 'Янги обуначи', body: 'Сизга янги обуначи қўшилди.' },
    ru: { title: 'Новый подписчик', body: 'У вас новый подписчик.' },
    en: { title: 'New follower', body: 'You have a new follower.' },
  },
  // API `comments.service`: params = { actorName, trackTitle }.
  'notifications.comment_reply': {
    'uz-Latn': {
      title: 'Izohingizga javob',
      body: '{actorName} «{trackTitle}» ostidagi izohingizga javob yozdi.',
    },
    'uz-Cyrl': {
      title: 'Изоҳингизга жавоб',
      body: '{actorName} «{trackTitle}» остидаги изоҳингизга жавоб ёзди.',
    },
    ru: {
      title: 'Ответ на комментарий',
      body: '{actorName} ответил(а) на ваш комментарий к «{trackTitle}».',
    },
    en: {
      title: 'Reply to your comment',
      body: '{actorName} replied to your comment on "{trackTitle}".',
    },
  },
  'notifications.comment_like': {
    'uz-Latn': { title: 'Izohingiz yoqdi', body: '«{title}» ostidagi izohingiz kimgadir yoqdi.' },
    'uz-Cyrl': { title: 'Изоҳингиз ёқди', body: '«{title}» остидаги изоҳингиз кимгадир ёқди.' },
    ru: { title: 'Ваш комментарий понравился', body: 'Ваш комментарий к «{title}» понравился.' },
    en: { title: 'Your comment was liked', body: 'Someone liked your comment on "{title}".' },
  },
  'notifications.moderation_approved': {
    'uz-Latn': { title: 'Moderatsiyadan oʻtdi', body: '«{title}» tasdiqlandi.' },
    'uz-Cyrl': { title: 'Модерациядан ўтди', body: '«{title}» тасдиқланди.' },
    ru: { title: 'Модерация пройдена', body: '«{title}» одобрен.' },
    en: { title: 'Approved', body: '"{title}" has been approved.' },
  },
  'notifications.moderation_rejected': {
    'uz-Latn': {
      title: 'Moderatsiya natijasi',
      body: '«{title}» rad etildi. Tafsilotlar kabinetda.',
    },
    'uz-Cyrl': {
      title: 'Модерация натижаси',
      body: '«{title}» рад этилди. Тафсилотлар кабинетда.',
    },
    ru: { title: 'Результат модерации', body: '«{title}» отклонён. Подробности в кабинете.' },
    en: {
      title: 'Moderation result',
      body: '"{title}" was rejected. See details in your dashboard.',
    },
  },
  'notifications.contract_required': {
    'uz-Latn': {
      title: 'Shartnomani imzolang',
      body: 'Davom etish uchun yangi shartnoma versiyasini imzolang.',
    },
    'uz-Cyrl': {
      title: 'Шартномани имзоланг',
      body: 'Давом этиш учун янги шартнома версиясини имзоланг.',
    },
    ru: { title: 'Подпишите договор', body: 'Чтобы продолжить, подпишите новую версию договора.' },
    en: { title: 'Please sign the contract', body: 'Sign the new contract version to continue.' },
  },
  'notifications.legal_update': {
    'uz-Latn': {
      title: 'Hujjat yangilanmoqda: {document}',
      body: '«{document}» ning yangi tahriri {date} dan kuchga kiradi. Oʻzgarishlar bilan tanishib chiqing.',
    },
    'uz-Cyrl': {
      title: 'Ҳужжат янгиланмоқда: {document}',
      body: '«{document}» нинг янги таҳрири {date} дан кучга киради. Ўзгаришлар билан танишиб чиқинг.',
    },
    ru: {
      title: 'Обновление документа: {document}',
      body: 'Новая редакция «{document}» вступит в силу {date}. Пожалуйста, ознакомьтесь с изменениями.',
    },
    en: {
      title: 'Policy update: {document}',
      body: 'A new version of "{document}" takes effect on {date}. Please review the changes.',
    },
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
    en: {
      title: 'Subscription renewed',
      body: 'Your Premium subscription is renewed until {date}.',
    },
  },
  'notifications.subscription_expiring': {
    'uz-Latn': { title: 'Obuna tugamoqda', body: 'Premium obunangiz {date} kuni tugaydi.' },
    'uz-Cyrl': { title: 'Обуна тугамоқда', body: 'Premium обунангиз {date} куни тугайди.' },
    ru: { title: 'Подписка заканчивается', body: 'Ваша подписка Premium закончится {date}.' },
    en: { title: 'Subscription ending soon', body: 'Your Premium subscription ends on {date}.' },
  },
  'notifications.subscription_expired': {
    'uz-Latn': {
      title: 'Obuna tugadi',
      body: 'Premium obunangiz tugadi. Qayta yoqish uchun ilovaga kiring.',
    },
    'uz-Cyrl': {
      title: 'Обуна тугади',
      body: 'Premium обунангиз тугади. Қайта ёқиш учун иловага киринг.',
    },
    ru: {
      title: 'Подписка закончилась',
      body: 'Подписка Premium закончилась. Откройте приложение, чтобы продлить.',
    },
    en: {
      title: 'Subscription ended',
      body: 'Your Premium subscription has ended. Open the app to renew.',
    },
  },
  'notifications.payment_succeeded': {
    'uz-Latn': { title: 'Toʻlov qabul qilindi', body: '{amount} soʻm toʻlov muvaffaqiyatli.' },
    'uz-Cyrl': { title: 'Тўлов қабул қилинди', body: '{amount} сўм тўлов муваффақиятли.' },
    ru: { title: 'Платёж принят', body: 'Платёж на {amount} сум прошёл успешно.' },
    en: { title: 'Payment received', body: 'Your payment of {amount} UZS was successful.' },
  },
  'notifications.payment_failed': {
    'uz-Latn': {
      title: 'Toʻlov oʻtmadi',
      body: 'Obuna toʻlovi amalga oshmadi. Kartangizni tekshiring.',
    },
    'uz-Cyrl': {
      title: 'Тўлов ўтмади',
      body: 'Обуна тўлови амалга ошмади. Картангизни текширинг.',
    },
    ru: { title: 'Платёж не прошёл', body: 'Не удалось списать оплату подписки. Проверьте карту.' },
    en: {
      title: 'Payment failed',
      body: 'We could not charge your subscription. Please check your card.',
    },
  },
  'notifications.payout_sent': {
    'uz-Latn': { title: 'Toʻlov yuborildi', body: '{amount} soʻm hisobingizga yuborildi.' },
    'uz-Cyrl': { title: 'Тўлов юборилди', body: '{amount} сўм ҳисобингизга юборилди.' },
    ru: { title: 'Выплата отправлена', body: '{amount} сум отправлены на ваш счёт.' },
    en: { title: 'Payout sent', body: '{amount} UZS has been sent to your account.' },
  },
  // API admin `payout-accounts` qarori: params = { account, holder, reason? }.
  'notifications.payout_account_verified': {
    'uz-Latn': {
      title: 'Rekvizitlar tasdiqlandi',
      body: '{holder}: {account} hisobi tasdiqlandi. Toʻlovlar shu hisobga oʻtkaziladi.',
    },
    'uz-Cyrl': {
      title: 'Реквизитлар тасдиқланди',
      body: '{holder}: {account} ҳисоби тасдиқланди. Тўловлар шу ҳисобга ўтказилади.',
    },
    ru: {
      title: 'Реквизиты подтверждены',
      body: '{holder}: счёт {account} подтверждён. Выплаты будут поступать на него.',
    },
    en: {
      title: 'Payout details verified',
      body: '{holder}: account {account} is verified. Payouts will be sent to it.',
    },
  },
  'notifications.payout_account_rejected': {
    'uz-Latn': {
      title: 'Rekvizitlar rad etildi',
      body: '{holder}: {account} hisobi rad etildi. Sabab: {reason}. Studioda rekvizitlarni qayta kiriting.',
    },
    'uz-Cyrl': {
      title: 'Реквизитлар рад этилди',
      body: '{holder}: {account} ҳисоби рад этилди. Сабаб: {reason}. Студиода реквизитларни қайта киритинг.',
    },
    ru: {
      title: 'Реквизиты отклонены',
      body: '{holder}: счёт {account} отклонён. Причина: {reason}. Введите реквизиты заново в студии.',
    },
    en: {
      title: 'Payout details rejected',
      body: '{holder}: account {account} was rejected. Reason: {reason}. Please re-enter your details in Studio.',
    },
  },
  // Platforma ulushi (API `PlatformShareNoticeService`): params = { holder, date, from, to }.
  'notifications.platform_share_changed': {
    'uz-Latn': {
      title: 'Platforma ulushi oʻzgaradi',
      body: '{holder}: {date} dan platforma ulushi {to}% boʻladi (avval {from}%). Shu sanagacha avvalgi ulush amal qiladi.',
    },
    'uz-Cyrl': {
      title: 'Платформа улуши ўзгаради',
      body: '{holder}: {date} дан платформа улуши {to}% бўлади (аввал {from}%). Шу санагача аввалги улуш амал қилади.',
    },
    ru: {
      title: 'Доля платформы изменится',
      body: '{holder}: с {date} доля платформы составит {to}% (ранее {from}%). До этой даты действует прежняя доля.',
    },
    en: {
      title: 'Platform share is changing',
      body: '{holder}: from {date} the platform share will be {to}% (previously {from}%). The previous share applies until then.',
    },
  },
  // Rejalashtirilgan o'zgarish bekor qilindi: `from` — bekor bo'lgan foiz, `to` — amalda qoladigani.
  'notifications.platform_share_cancelled': {
    'uz-Latn': {
      title: 'Platforma ulushi oʻzgarmaydi',
      body: '{holder}: {date} dan rejalashtirilgan {from}% bekor qilindi. Platforma ulushi {to}% boʻlib qoladi.',
    },
    'uz-Cyrl': {
      title: 'Платформа улуши ўзгармайди',
      body: '{holder}: {date} дан режалаштирилган {from}% бекор қилинди. Платформа улуши {to}% бўлиб қолади.',
    },
    ru: {
      title: 'Доля платформы не изменится',
      body: '{holder}: запланированные с {date} {from}% отменены. Доля платформы остаётся {to}%.',
    },
    en: {
      title: 'Platform share stays the same',
      body: '{holder}: the {from}% planned from {date} has been cancelled. The platform share stays at {to}%.',
    },
  },
  // API admin `payout-requests` (I-1): params = { amount, holder, account, reference?, reason? }.
  'notifications.payout_request_approved': {
    'uz-Latn': {
      title: 'Toʻlov soʻrovi tasdiqlandi',
      body: '{holder}: {amount} soʻm chiqarib olish soʻrovi tasdiqlandi. Pul {account} hisobiga oʻtkazilmoqda.',
    },
    'uz-Cyrl': {
      title: 'Тўлов сўрови тасдиқланди',
      body: '{holder}: {amount} сўм чиқариб олиш сўрови тасдиқланди. Пул {account} ҳисобига ўтказилмоқда.',
    },
    ru: {
      title: 'Запрос на вывод одобрен',
      body: '{holder}: запрос на вывод {amount} сум одобрен. Деньги переводятся на счёт {account}.',
    },
    en: {
      title: 'Payout request approved',
      body: '{holder}: your request to withdraw {amount} UZS was approved. The money is being sent to {account}.',
    },
  },
  'notifications.payout_request_paid': {
    'uz-Latn': {
      title: 'Pul oʻtkazildi',
      body: '{holder}: {amount} soʻm {account} hisobiga oʻtkazildi. Toʻlov raqami: {reference}.',
    },
    'uz-Cyrl': {
      title: 'Пул ўтказилди',
      body: '{holder}: {amount} сўм {account} ҳисобига ўтказилди. Тўлов рақами: {reference}.',
    },
    ru: {
      title: 'Деньги отправлены',
      body: '{holder}: {amount} сум отправлены на счёт {account}. Номер платежа: {reference}.',
    },
    en: {
      title: 'Payout sent',
      body: '{holder}: {amount} UZS was sent to {account}. Payment reference: {reference}.',
    },
  },
  'notifications.payout_request_rejected': {
    'uz-Latn': {
      title: 'Toʻlov soʻrovi rad etildi',
      body: '{holder}: {amount} soʻm chiqarib olish soʻrovi rad etildi. Sabab: {reason}. Summa balansingizga qaytarildi.',
    },
    'uz-Cyrl': {
      title: 'Тўлов сўрови рад этилди',
      body: '{holder}: {amount} сўм чиқариб олиш сўрови рад этилди. Сабаб: {reason}. Сумма балансингизга қайтарилди.',
    },
    ru: {
      title: 'Запрос на вывод отклонён',
      body: '{holder}: запрос на вывод {amount} сум отклонён. Причина: {reason}. Сумма возвращена на баланс.',
    },
    en: {
      title: 'Payout request rejected',
      body: '{holder}: your request to withdraw {amount} UZS was rejected. Reason: {reason}. The amount is back in your balance.',
    },
  },
  'notifications.payout_request_failed': {
    'uz-Latn': {
      title: 'Toʻlov amalga oshmadi',
      body: '{holder}: {amount} soʻm oʻtkazmasi bank tomonidan qaytarildi. Sabab: {reason}. Summa balansingizga qaytarildi — rekvizitlarni tekshirib, qayta soʻrov yuboring.',
    },
    'uz-Cyrl': {
      title: 'Тўлов амалга ошмади',
      body: '{holder}: {amount} сўм ўтказмаси банк томонидан қайтарилди. Сабаб: {reason}. Сумма балансингизга қайтарилди — реквизитларни текшириб, қайта сўров юборинг.',
    },
    ru: {
      title: 'Выплата не прошла',
      body: '{holder}: банк вернул перевод {amount} сум. Причина: {reason}. Сумма возвращена на баланс — проверьте реквизиты и отправьте запрос снова.',
    },
    en: {
      title: 'Payout failed',
      body: '{holder}: the bank returned the {amount} UZS transfer. Reason: {reason}. The amount is back in your balance — check your details and request again.',
    },
  },
  'notifications.royalty_statement': {
    'uz-Latn': {
      title: 'Royalti hisoboti tayyor',
      body: '{period} davri uchun hisobot kabinetda.',
    },
    'uz-Cyrl': { title: 'Роялти ҳисоботи тайёр', body: '{period} даври учун ҳисобот кабинетда.' },
    ru: { title: 'Отчёт по роялти готов', body: 'Отчёт за {period} доступен в кабинете.' },
    en: {
      title: 'Royalty statement ready',
      body: 'Your statement for {period} is available in your dashboard.',
    },
  },
  'notifications.support_reply': {
    'uz-Latn': { title: 'Qoʻllab-quvvatlash javobi', body: 'Murojaatingizga javob berildi.' },
    'uz-Cyrl': { title: 'Қўллаб-қувватлаш жавоби', body: 'Мурожаатингизга жавоб берилди.' },
    ru: { title: 'Ответ поддержки', body: 'На ваше обращение ответили.' },
    en: { title: 'Support reply', body: 'Your support request has a new reply.' },
  },
  'notifications.data_export_ready': {
    'uz-Latn': {
      title: 'Maʼlumotlaringiz tayyor',
      body: 'Shaxsiy maʼlumotlaringiz arxivi tayyor. Havola {days} kun amal qiladi: {link}',
    },
    'uz-Cyrl': {
      title: 'Маълумотларингиз тайёр',
      body: 'Шахсий маълумотларингиз архиви тайёр. Ҳавола {days} кун амал қилади: {link}',
    },
    ru: {
      title: 'Ваши данные готовы',
      body: 'Архив ваших персональных данных готов. Ссылка действует {days} дн.: {link}',
    },
    en: {
      title: 'Your data is ready',
      body: 'Your personal data archive is ready. The link is valid for {days} days: {link}',
    },
  },
  'notifications.account_deleted': {
    'uz-Latn': {
      title: 'Akkaunt oʻchirildi',
      body: 'Soʻrovingiz boʻyicha ZoʻrNavo akkauntingiz oʻchirildi.',
    },
    'uz-Cyrl': {
      title: 'Аккаунт ўчирилди',
      body: 'Сўровингиз бўйича ZoʻrNavo аккаунтингиз ўчирилди.',
    },
    ru: { title: 'Аккаунт удалён', body: 'По вашему запросу аккаунт ZoʻrNavo удалён.' },
    en: { title: 'Account deleted', body: 'Your ZoʻrNavo account has been deleted as requested.' },
  },
  // ---------------------------------------------------------------- billing (API SubscriptionLifecycle)
  'notifications.billing.activated': {
    'uz-Latn': {
      title: 'Premium faollashtirildi',
      body: 'Premium obunangiz {until} gacha faol. Yoqimli tinglash!',
    },
    'uz-Cyrl': {
      title: 'Premium фаоллаштирилди',
      body: 'Premium обунангиз {until} гача фаол. Ёқимли тинглаш!',
    },
    ru: {
      title: 'Premium активирован',
      body: 'Подписка Premium активна до {until}. Приятного прослушивания!',
    },
    en: {
      title: 'Premium activated',
      body: 'Your Premium subscription is active until {until}. Enjoy!',
    },
  },
  'notifications.billing.activation_conflict': {
    'uz-Latn': {
      title: 'Toʻlov tekshirilmoqda',
      body: 'Toʻlovingiz qabul qilindi, lekin obunani faollashtirishda muammo boʻldi. Qoʻllab-quvvatlash xizmati bogʻlanadi.',
    },
    'uz-Cyrl': {
      title: 'Тўлов текширилмоқда',
      body: 'Тўловингиз қабул қилинди, лекин обунани фаоллаштиришда муаммо бўлди. Қўллаб-қувватлаш хизмати боғланади.',
    },
    ru: {
      title: 'Платёж проверяется',
      body: 'Платёж получен, но при активации подписки возникла проблема. Служба поддержки свяжется с вами.',
    },
    en: {
      title: 'Payment under review',
      body: 'We received your payment but could not activate the subscription. Support will contact you.',
    },
  },
  'notifications.billing.ended': {
    'uz-Latn': { title: 'Obuna tugadi', body: 'Premium obunangiz yakunlandi.' },
    'uz-Cyrl': { title: 'Обуна тугади', body: 'Premium обунангиз якунланди.' },
    ru: { title: 'Подписка завершена', body: 'Ваша подписка Premium завершена.' },
    en: { title: 'Subscription ended', body: 'Your Premium subscription has ended.' },
  },
  'notifications.billing.expired': {
    'uz-Latn': {
      title: 'Obuna muddati tugadi',
      body: 'Premium obunangiz muddati tugadi. Qayta yoqish uchun ilovaga kiring.',
    },
    'uz-Cyrl': {
      title: 'Обуна муддати тугади',
      body: 'Premium обунангиз муддати тугади. Қайта ёқиш учун иловага киринг.',
    },
    ru: {
      title: 'Срок подписки истёк',
      body: 'Срок подписки Premium истёк. Откройте приложение, чтобы продлить.',
    },
    en: {
      title: 'Subscription expired',
      body: 'Your Premium subscription has expired. Open the app to renew.',
    },
  },
  'notifications.billing.family_invite': {
    'uz-Latn': {
      title: 'Oilaviy obunaga taklif',
      body: 'Sizni Premium Family obunasiga taklif qilishdi.',
    },
    'uz-Cyrl': {
      title: 'Оилавий обунага таклиф',
      body: 'Сизни Premium Family обунасига таклиф қилишди.',
    },
    ru: {
      title: 'Приглашение в семейную подписку',
      body: 'Вас пригласили в подписку Premium Family.',
    },
    en: {
      title: 'Family plan invitation',
      body: 'You have been invited to a Premium Family plan.',
    },
  },
  'notifications.billing.member_joined': {
    'uz-Latn': {
      title: 'Oilaga aʼzo qoʻshildi',
      body: 'Premium Family obunangizga yangi aʼzo qoʻshildi.',
    },
    'uz-Cyrl': {
      title: 'Оилага аъзо қўшилди',
      body: 'Premium Family обунангизга янги аъзо қўшилди.',
    },
    ru: {
      title: 'Новый участник',
      body: 'К вашей подписке Premium Family присоединился новый участник.',
    },
    en: { title: 'Member joined', body: 'A new member joined your Premium Family plan.' },
  },
  'notifications.billing.past_due': {
    'uz-Latn': {
      title: 'Toʻlov kechikdi',
      body: 'Obuna toʻlovi amalga oshmadi. Premium {until} gacha saqlanadi — kartani yangilang.',
    },
    'uz-Cyrl': {
      title: 'Тўлов кечикди',
      body: 'Обуна тўлови амалга ошмади. Premium {until} гача сақланади — картани янгиланг.',
    },
    ru: {
      title: 'Платёж просрочен',
      body: 'Не удалось списать оплату. Premium сохранится до {until} — обновите карту.',
    },
    en: {
      title: 'Payment past due',
      body: 'We could not charge your subscription. Premium stays active until {until} — please update your card.',
    },
  },
  'notifications.billing.payment_failed': {
    'uz-Latn': {
      title: 'Toʻlov oʻtmadi',
      body: 'Obuna toʻlovi amalga oshmadi. Kartangizni tekshiring.',
    },
    'uz-Cyrl': {
      title: 'Тўлов ўтмади',
      body: 'Обуна тўлови амалга ошмади. Картангизни текширинг.',
    },
    ru: { title: 'Платёж не прошёл', body: 'Не удалось списать оплату подписки. Проверьте карту.' },
    en: {
      title: 'Payment failed',
      body: 'We could not charge your subscription. Please check your card.',
    },
  },
  'notifications.billing.renewal_reminder': {
    'uz-Latn': { title: 'Obuna yangilanadi', body: 'Premium obunangiz {until} kuni yangilanadi.' },
    'uz-Cyrl': { title: 'Обуна янгиланади', body: 'Premium обунангиз {until} куни янгиланади.' },
    ru: { title: 'Скоро продление', body: 'Подписка Premium будет продлена {until}.' },
    en: { title: 'Renewal coming up', body: 'Your Premium subscription renews on {until}.' },
  },
  'notifications.billing.renewed': {
    'uz-Latn': { title: 'Obuna yangilandi', body: 'Premium obunangiz {until} gacha uzaytirildi.' },
    'uz-Cyrl': { title: 'Обуна янгиланди', body: 'Premium обунангиз {until} гача узайтирилди.' },
    ru: { title: 'Подписка продлена', body: 'Подписка Premium продлена до {until}.' },
    en: {
      title: 'Subscription renewed',
      body: 'Your Premium subscription is renewed until {until}.',
    },
  },
  'notifications.billing.trial_started': {
    'uz-Latn': {
      title: 'Sinov davri boshlandi',
      body: 'Premium sinov davri {until} gacha. Yoqimli tinglash!',
    },
    'uz-Cyrl': {
      title: 'Синов даври бошланди',
      body: 'Premium синов даври {until} гача. Ёқимли тинглаш!',
    },
    ru: {
      title: 'Пробный период начался',
      body: 'Пробный Premium действует до {until}. Приятного прослушивания!',
    },
    en: { title: 'Trial started', body: 'Your Premium trial runs until {until}. Enjoy!' },
  },
  // API `WelcomeTrialService`: params = { days, until }.
  'notifications.billing.welcome_trial_started': {
    'uz-Latn': {
      title: 'Premium sinov boshlandi',
      body: '{days} kunlik bepul Premium sovgʻa! {until} gacha reklamasiz va istalgan trekni tinglang.',
    },
    'uz-Cyrl': {
      title: 'Premium синов бошланди',
      body: '{days} кунлик бепул Premium совға! {until} гача рекламасиз ва истаган трекни тингланг.',
    },
    ru: {
      title: 'Пробный Premium начался',
      body: '{days} дней Premium в подарок! До {until} — без рекламы и любой трек на выбор.',
    },
    en: {
      title: 'Your Premium trial started',
      body: '{days} days of Premium on us! Ad-free, any track you like, until {until}.',
    },
  },
  'notifications.billing.welcome_trial_ending': {
    'uz-Latn': {
      title: 'Premium sinov tugayapti',
      body: 'Sinovga {days} kun qoldi ({until}). Premiumʼni saqlab qolish uchun obunani rasmiylashtiring.',
    },
    'uz-Cyrl': {
      title: 'Premium синов тугаяпти',
      body: "Синовга {days} кун қолди ({until}). Premium'ни сақлаб қолиш учун обунани расмийлаштиринг.",
    },
    ru: {
      title: 'Пробный Premium заканчивается',
      body: 'До конца пробного периода {days} дн. ({until}). Оформите подписку, чтобы сохранить Premium.',
    },
    en: {
      title: 'Your Premium trial is ending',
      body: '{days} day(s) left in your trial ({until}). Subscribe to keep Premium.',
    },
  },
  'notifications.billing.welcome_trial_ended': {
    'uz-Latn': {
      title: 'Premium sinov tugadi',
      body: 'Endi bepul tarifdasiz. Premium bilan reklamasiz va istalgan trekni tinglang.',
    },
    'uz-Cyrl': {
      title: 'Premium синов тугади',
      body: 'Энди бепул тарифдасиз. Premium билан рекламасиз ва истаган трекни тингланг.',
    },
    ru: {
      title: 'Пробный Premium закончился',
      body: 'Теперь у вас бесплатный тариф. С Premium — без рекламы и любой трек на выбор.',
    },
    en: {
      title: 'Your Premium trial ended',
      body: 'You are now on the free plan. Get Premium for ad-free listening and any track you like.',
    },
  },
  // ---------------------------------------------------------------- domen hodisalari (domain-events)
  'notifications.moderation_changes_requested': {
    'uz-Latn': {
      title: 'Oʻzgartirish soʻraldi',
      body: '«{title}» boʻyicha moderator oʻzgartirish soʻradi. Tafsilotlar kabinetda.',
    },
    'uz-Cyrl': {
      title: 'Ўзгартириш сўралди',
      body: '«{title}» бўйича модератор ўзгартириш сўради. Тафсилотлар кабинетда.',
    },
    ru: {
      title: 'Требуются изменения',
      body: 'Модератор запросил изменения для «{title}». Подробности в кабинете.',
    },
    en: {
      title: 'Changes requested',
      body: 'A moderator requested changes to "{title}". See details in your dashboard.',
    },
  },
  'notifications.takedown_applied': {
    'uz-Latn': {
      title: 'Kontent olib tashlandi',
      body: 'Huquq egasining shikoyati boʻyicha «{title}» vaqtincha olib tashlandi.',
    },
    'uz-Cyrl': {
      title: 'Контент олиб ташланди',
      body: 'Ҳуқуқ эгасининг шикояти бўйича «{title}» вақтинча олиб ташланди.',
    },
    ru: { title: 'Контент снят', body: '«{title}» снят по жалобе правообладателя.' },
    en: {
      title: 'Content taken down',
      body: '"{title}" was taken down following a rights holder claim.',
    },
  },
  'notifications.takedown_restored': {
    'uz-Latn': { title: 'Kontent tiklandi', body: '«{title}» qayta eʼlon qilindi.' },
    'uz-Cyrl': { title: 'Контент тикланди', body: '«{title}» қайта эълон қилинди.' },
    ru: { title: 'Контент восстановлен', body: '«{title}» снова доступен.' },
    en: { title: 'Content restored', body: '"{title}" is available again.' },
  },
  'notifications.partner_application_approved': {
    'uz-Latn': {
      title: 'Ariza tasdiqlandi',
      body: 'Hamkorlik arizangiz tasdiqlandi. Kabinetga kiring.',
    },
    'uz-Cyrl': {
      title: 'Ариза тасдиқланди',
      body: 'Ҳамкорлик аризангиз тасдиқланди. Кабинетга киринг.',
    },
    ru: { title: 'Заявка одобрена', body: 'Ваша партнёрская заявка одобрена. Войдите в кабинет.' },
    en: {
      title: 'Application approved',
      body: 'Your partner application has been approved. Open your dashboard.',
    },
  },
  'notifications.partner_application_rejected': {
    'uz-Latn': { title: 'Ariza natijasi', body: 'Afsuski, hamkorlik arizangiz rad etildi.' },
    'uz-Cyrl': { title: 'Ариза натижаси', body: 'Афсуски, ҳамкорлик аризангиз рад этилди.' },
    ru: { title: 'Результат заявки', body: 'К сожалению, ваша партнёрская заявка отклонена.' },
    en: {
      title: 'Application result',
      body: 'Unfortunately, your partner application was declined.',
    },
  },
  // ---------------------------------------------------------------- xavfsizlik (API SecurityNotifier)
  'notifications.security.mfa_enabled': {
    'uz-Latn': {
      title: 'Ikki bosqichli himoya yoqildi',
      body: 'Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Икки босқичли ҳимоя ёқилди',
      body: 'Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Двухфакторная защита включена',
      body: 'Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: 'Two-factor authentication enabled',
      body: "If this wasn't you, change your password now and contact support.",
    },
  },
  'notifications.security.mfa_replaced': {
    'uz-Latn': {
      title: 'Ikki bosqichli himoya almashtirildi',
      body: 'Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Икки босқичли ҳимоя алмаштирилди',
      body: 'Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Двухфакторная защита заменена',
      body: 'Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: 'Two-factor authentication replaced',
      body: "If this wasn't you, change your password now and contact support.",
    },
  },
  'notifications.security.mfa_disabled': {
    'uz-Latn': {
      title: 'Ikki bosqichli himoya oʻchirildi',
      body: 'Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Икки босқичли ҳимоя ўчирилди',
      body: 'Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Двухфакторная защита отключена',
      body: 'Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: 'Two-factor authentication disabled',
      body: "If this wasn't you, change your password now and contact support.",
    },
  },
  'notifications.security.mfa_recovery_codes_regenerated': {
    'uz-Latn': {
      title: 'Zaxira kodlar yangilandi',
      body: 'Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Захира кодлар янгиланди',
      body: 'Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Резервные коды обновлены',
      body: 'Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: 'Recovery codes regenerated',
      body: "If this wasn't you, change your password now and contact support.",
    },
  },
  'notifications.security.mfa_recovery_code_used': {
    'uz-Latn': {
      title: 'Zaxira kod bilan kirildi',
      body: 'Akkauntingizga 2FA zaxira kodi bilan kirildi. Qolgan kodlar: {remaining}. Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Захира код билан кирилди',
      body: 'Аккаунтингизга 2FA захира коди билан кирилди. Қолган кодлар: {remaining}. Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Вход по резервному коду',
      body: 'В ваш аккаунт вошли с резервным кодом 2FA. Осталось кодов: {remaining}. Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: 'Recovery code used to sign in',
      body: "Someone signed in to your account with a 2FA recovery code. Codes left: {remaining}. If this wasn't you, change your password now and contact support.",
    },
  },
  'notifications.security.mfa_enrolment_token_issued': {
    'uz-Latn': {
      title: '2FA sozlash havolasi berildi',
      body: 'Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: '2FA созлаш ҳаволаси берилди',
      body: 'Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Выдана ссылка настройки 2FA',
      body: 'Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: '2FA setup link issued',
      body: "If this wasn't you, change your password now and contact support.",
    },
  },
  'notifications.security.login_method_linked': {
    'uz-Latn': {
      title: 'Kirish usuli qoʻshildi',
      body: 'Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Кириш усули қўшилди',
      body: 'Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Добавлен способ входа',
      body: 'Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: 'Sign-in method added',
      body: "If this wasn't you, change your password now and contact support.",
    },
  },
  'notifications.security.login_method_unlinked': {
    'uz-Latn': {
      title: 'Kirish usuli olib tashlandi',
      body: 'Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Кириш усули олиб ташланди',
      body: 'Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Способ входа удалён',
      body: 'Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: 'Sign-in method removed',
      body: "If this wasn't you, change your password now and contact support.",
    },
  },
  'notifications.security.register_attempt_existing_email': {
    'uz-Latn': {
      title: 'Roʻyxatdan oʻtishga urinish',
      body: 'Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Рўйхатдан ўтишга уриниш',
      body: 'Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Попытка регистрации',
      body: 'Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: 'Sign-up attempt',
      body: "If this wasn't you, change your password now and contact support.",
    },
  },
  'notifications.security.password_reset': {
    'uz-Latn': {
      title: 'Parol tiklandi',
      body: 'Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Парол тикланди',
      body: 'Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Пароль сброшен',
      body: 'Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: 'Password reset',
      body: "If this wasn't you, change your password now and contact support.",
    },
  },
  'notifications.security.password_changed': {
    'uz-Latn': {
      title: 'Parol oʻzgartirildi',
      body: 'Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Парол ўзгартирилди',
      body: 'Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Пароль изменён',
      body: 'Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: 'Password changed',
      body: "If this wasn't you, change your password now and contact support.",
    },
  },
  'notifications.security.new_login': {
    'uz-Latn': {
      title: 'Yangi qurilmadan kirildi',
      body: 'Akkauntingizga {device} orqali kirildi. Bu siz boʻlmasangiz, Sozlamalarda barcha qurilmalardan chiqing.',
    },
    'uz-Cyrl': {
      title: 'Янги қурилмадан кирилди',
      body: 'Аккаунтингизга {device} орқали кирилди. Бу сиз бўлмасангиз, Созламаларда барча қурилмалардан чиқинг.',
    },
    ru: {
      title: 'Вход с нового устройства',
      body: 'В ваш аккаунт вошли через {device}. Если это были не вы, выйдите на всех устройствах в настройках.',
    },
    en: {
      title: 'New device sign-in',
      body: 'Your account was signed in to from {device}. If this wasn’t you, sign out of all devices in Settings.',
    },
  },
  'notifications.security.email_changed': {
    'uz-Latn': {
      title: 'Email oʻzgartirildi',
      body: 'Agar bu siz boʻlmasangiz, darhol parolni almashtiring va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Email ўзгартирилди',
      body: 'Агар бу сиз бўлмасангиз, дарҳол паролни алмаштиринг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Email изменён',
      body: 'Если это были не вы, срочно смените пароль и напишите в поддержку.',
    },
    en: {
      title: 'Email changed',
      body: "If this wasn't you, change your password now and contact support.",
    },
  },
  // ---------------------------------------------------------------- tranzaksion xatlar (`mail` navbati, API MailerService)
  'mail.email_verify': {
    'uz-Latn': {
      title: 'Emailingizni tasdiqlang',
      body: 'ZoʻrNavo akkauntingiz uchun emailni tasdiqlash uchun tugmani bosing. Havola {ttlHours} soat amal qiladi. Agar siz soʻramagan boʻlsangiz, bu xatni eʼtiborsiz qoldiring.',
    },
    'uz-Cyrl': {
      title: 'Emailингизни тасдиқланг',
      body: 'ZoʻrNavo аккаунтингиз учун emailни тасдиқлаш учун тугмани босинг. Ҳавола {ttlHours} соат амал қилади. Агар сиз сўрамаган бўлсангиз, бу хатни эътиборсиз қолдиринг.',
    },
    ru: {
      title: 'Подтвердите email',
      body: 'Нажмите кнопку, чтобы подтвердить email для аккаунта ZoʻrNavo. Ссылка действует {ttlHours} ч. Если вы этого не запрашивали, просто проигнорируйте письмо.',
    },
    en: {
      title: 'Confirm your email',
      body: 'Click the button to confirm the email for your ZoʻrNavo account. The link is valid for {ttlHours} hours. If you did not request this, ignore this email.',
    },
  },
  'mail.password_reset': {
    'uz-Latn': {
      title: 'Parolni tiklash',
      body: 'Yangi parol oʻrnatish uchun tugmani bosing. Havola {ttlMinutes} daqiqa amal qiladi. Agar siz soʻramagan boʻlsangiz, parolingiz oʻzgarmaydi.',
    },
    'uz-Cyrl': {
      title: 'Паролни тиклаш',
      body: 'Янги парол ўрнатиш учун тугмани босинг. Ҳавола {ttlMinutes} дақиқа амал қилади. Агар сиз сўрамаган бўлсангиз, паролингиз ўзгармайди.',
    },
    ru: {
      title: 'Сброс пароля',
      body: 'Нажмите кнопку, чтобы задать новый пароль. Ссылка действует {ttlMinutes} мин. Если вы этого не запрашивали, пароль не изменится.',
    },
    en: {
      title: 'Reset your password',
      body: 'Click the button to set a new password. The link is valid for {ttlMinutes} minutes. If you did not request this, your password stays the same.',
    },
  },
  'mail.email_change_verify': {
    'uz-Latn': {
      title: 'Yangi emailni tasdiqlang',
      body: 'ZoʻrNavo akkauntingizga shu manzilni bogʻlash uchun tugmani bosing. Havola {ttlMinutes} daqiqa amal qiladi.',
    },
    'uz-Cyrl': {
      title: 'Янги emailни тасдиқланг',
      body: 'ZoʻrNavo аккаунтингизга шу манзилни боғлаш учун тугмани босинг. Ҳавола {ttlMinutes} дақиқа амал қилади.',
    },
    ru: {
      title: 'Подтвердите новый email',
      body: 'Нажмите кнопку, чтобы привязать этот адрес к аккаунту ZoʻrNavo. Ссылка действует {ttlMinutes} мин.',
    },
    en: {
      title: 'Confirm your new email',
      body: 'Click the button to link this address to your ZoʻrNavo account. The link is valid for {ttlMinutes} minutes.',
    },
  },
  'mail.email_changed_notice': {
    'uz-Latn': {
      title: 'Email oʻzgartirildi',
      body: 'ZoʻrNavo akkauntingiz emaili {newEmail} ga oʻzgartirildi. Agar bu siz boʻlmasangiz, darhol qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Email ўзгартирилди',
      body: 'ZoʻrNavo аккаунтингиз emailи {newEmail} га ўзгартирилди. Агар бу сиз бўлмасангиз, дарҳол қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Email изменён',
      body: 'Email аккаунта ZoʻrNavo изменён на {newEmail}. Если это были не вы, срочно напишите в поддержку.',
    },
    en: {
      title: 'Email changed',
      body: "The email on your ZoʻrNavo account was changed to {newEmail}. If this wasn't you, contact support immediately.",
    },
  },
  'mail.password_changed_notice': {
    'uz-Latn': {
      title: 'Parol oʻzgartirildi',
      body: 'ZoʻrNavo akkauntingiz paroli oʻzgartirildi. Agar bu siz boʻlmasangiz, parolni tiklang va qoʻllab-quvvatlash xizmatiga yozing.',
    },
    'uz-Cyrl': {
      title: 'Парол ўзгартирилди',
      body: 'ZoʻrNavo аккаунтингиз пароли ўзгартирилди. Агар бу сиз бўлмасангиз, паролни тикланг ва қўллаб-қувватлаш хизматига ёзинг.',
    },
    ru: {
      title: 'Пароль изменён',
      body: 'Пароль аккаунта ZoʻrNavo изменён. Если это были не вы, сбросьте пароль и напишите в поддержку.',
    },
    en: {
      title: 'Password changed',
      body: "The password on your ZoʻrNavo account was changed. If this wasn't you, reset it and contact support.",
    },
  },
  'notifications.campaign': {
    'uz-Latn': { title: '{title}', body: '{body}' },
    'uz-Cyrl': { title: '{title}', body: '{body}' },
    ru: { title: '{title}', body: '{body}' },
    en: { title: '{title}', body: '{body}' },
  },
  'notifications.system': {
    'uz-Latn': { title: 'ZoʻrNavo', body: 'Sizda yangi xabar bor.' },
    'uz-Cyrl': { title: 'ZoʻrNavo', body: 'Сизда янги хабар бор.' },
    ru: { title: 'ZoʻrNavo', body: 'У вас новое сообщение.' },
    en: { title: 'ZoʻrNavo', body: 'You have a new message.' },
  },
  // Erta tinglash (presale) — API PresaleService / PresaleJobsService / PresaleRefundService.
  'notifications.presale.approved': {
    'uz-Latn': {
      title: 'Erta tinglash tasdiqlandi',
      body: '«{title}» erta tinglash sahifasi tasdiqlandi. Sotuv belgilangan vaqtda boshlanadi.',
    },
    'uz-Cyrl': {
      title: 'Эрта тинглаш тасдиқланди',
      body: '«{title}» эрта тинглаш саҳифаси тасдиқланди. Сотув белгиланган вақтда бошланади.',
    },
    ru: {
      title: 'Ранний доступ одобрен',
      body: 'Страница раннего доступа «{title}» одобрена. Продажи начнутся в назначенное время.',
    },
    en: {
      title: 'Early access approved',
      body: 'The early access page for "{title}" is approved. Sales start at the scheduled time.',
    },
  },
  'notifications.presale.rejected': {
    'uz-Latn': { title: 'Erta tinglash rad etildi', body: '«{title}»: {reason}' },
    'uz-Cyrl': { title: 'Эрта тинглаш рад этилди', body: '«{title}»: {reason}' },
    ru: { title: 'Ранний доступ отклонён', body: '«{title}»: {reason}' },
    en: { title: 'Early access rejected', body: '"{title}": {reason}' },
  },
  'notifications.presale.refund': {
    'uz-Latn': {
      title: 'Pul qaytarilmoqda',
      body: '«{title}» erta tinglash xaridingiz uchun toʻlov qaytarilmoqda.',
    },
    'uz-Cyrl': {
      title: 'Пул қайтарилмоқда',
      body: '«{title}» эрта тинглаш харидингиз учун тўлов қайтарилмоқда.',
    },
    ru: { title: 'Возврат средств', body: 'Оплата раннего доступа к «{title}» возвращается.' },
    en: {
      title: 'Refund in progress',
      body: 'Your early access payment for "{title}" is being refunded.',
    },
  },
  'notifications.presale.restored': {
    'uz-Latn': {
      title: 'Erta tinglash tiklandi',
      body: '«{title}» xaridingiz boʻyicha qaytarish bekor qilindi — tinglash yana ochiq.',
    },
    'uz-Cyrl': {
      title: 'Эрта тинглаш тикланди',
      body: '«{title}» харидингиз бўйича қайтариш бекор қилинди — тинглаш яна очиқ.',
    },
    ru: {
      title: 'Ранний доступ восстановлен',
      body: 'Возврат по покупке «{title}» отменён — прослушивание снова доступно.',
    },
    en: {
      title: 'Early access restored',
      body: 'The refund for your "{title}" purchase was reversed — listening is available again.',
    },
  },
  'notifications.presale.premiere_24h': {
    'uz-Latn': {
      title: 'Ertaga premyera',
      body: '{artist} — «{title}» premyerasiga 24 soat qoldi.',
    },
    'uz-Cyrl': {
      title: 'Эртага премьера',
      body: '{artist} — «{title}» премьерасига 24 соат қолди.',
    },
    ru: { title: 'Премьера завтра', body: '{artist} — до премьеры «{title}» осталось 24 часа.' },
    en: { title: 'Premiere tomorrow', body: '{artist} — "{title}" premieres in 24 hours.' },
  },
  'notifications.presale.premiere_24h_buyer': {
    'uz-Latn': {
      title: 'Ertaga premyera',
      body: '«{title}» ertaga hamma uchun chiqadi. Siz uni hozir ham tinglay olasiz — qoʻllab-quvvatlaganingiz uchun rahmat!',
    },
    'uz-Cyrl': {
      title: 'Эртага премьера',
      body: '«{title}» эртага ҳамма учун чиқади. Сиз уни ҳозир ҳам тинглай оласиз — қўллаб-қувватлаганингиз учун раҳмат!',
    },
    ru: {
      title: 'Премьера завтра',
      body: '«{title}» выходит для всех завтра. Вы уже можете слушать — спасибо за поддержку!',
    },
    en: {
      title: 'Premiere tomorrow',
      body: '"{title}" goes public tomorrow. You can already listen — thanks for your support!',
    },
  },
  'notifications.presale.premiere_1h': {
    'uz-Latn': {
      title: '1 soatdan keyin premyera',
      body: '{artist} — «{title}» bir soatdan keyin chiqadi.',
    },
    'uz-Cyrl': {
      title: '1 соатдан кейин премьера',
      body: '{artist} — «{title}» бир соатдан кейин чиқади.',
    },
    ru: { title: 'Премьера через час', body: '{artist} — «{title}» выходит через час.' },
    en: { title: 'Premiere in 1 hour', body: '{artist} — "{title}" is out in one hour.' },
  },
  'notifications.presale.premiere_1h_buyer': {
    'uz-Latn': {
      title: '1 soatdan keyin premyera',
      body: '«{title}» bir soatdan keyin hamma uchun ochiladi. Doʻstlaringizga ulashing!',
    },
    'uz-Cyrl': {
      title: '1 соатдан кейин премьера',
      body: '«{title}» бир соатдан кейин ҳамма учун очилади. Дўстларингизга улашинг!',
    },
    ru: {
      title: 'Премьера через час',
      body: '«{title}» станет доступен всем через час. Поделитесь с друзьями!',
    },
    en: {
      title: 'Premiere in 1 hour',
      body: '"{title}" opens to everyone in an hour. Share it with friends!',
    },
  },
  'notifications.artist.weekly': {
    'uz-Latn': {
      title: '«{artist}»: haftalik hisobot',
      body: 'Tinglashlar: {plays}. Yangi obunachilar: {followers}. Eng koʻp tinglangan: «{track}».',
    },
    'uz-Cyrl': {
      title: '«{artist}»: ҳафталик ҳисобот',
      body: 'Тинглашлар: {plays}. Янги обуначилар: {followers}. Энг кўп тингланган: «{track}».',
    },
    ru: {
      title: '«{artist}»: итоги недели',
      body: 'Прослушивания: {plays}. Новые подписчики: {followers}. Самая популярная: «{track}».',
    },
    en: {
      title: '“{artist}”: your week',
      body: 'Plays: {plays}. New followers: {followers}. Top song: “{track}”.',
    },
  },
  'notifications.artist.weekly_balance': {
    'uz-Latn': {
      title: '«{artist}»: haftalik hisobot',
      body: 'Tinglashlar: {plays}. Yangi obunachilar: {followers}. Eng koʻp tinglangan: «{track}». Hisobingizda: {balance} soʻm.',
    },
    'uz-Cyrl': {
      title: '«{artist}»: ҳафталик ҳисобот',
      body: 'Тинглашлар: {plays}. Янги обуначилар: {followers}. Энг кўп тингланган: «{track}». Ҳисобингизда: {balance} сўм.',
    },
    ru: {
      title: '«{artist}»: итоги недели',
      body: 'Прослушивания: {plays}. Новые подписчики: {followers}. Самая популярная: «{track}». На вашем счёте: {balance} сум.',
    },
    en: {
      title: '“{artist}”: your week',
      body: 'Plays: {plays}. New followers: {followers}. Top song: “{track}”. Your balance: {balance} UZS.',
    },
  },
  'notifications.presale.digest': {
    'uz-Latn': {
      title: 'Erta tinglash: kunlik sotuv',
      body: '«{title}»: oxirgi sutkada {count} ta xarid ({amount} soʻm). Jami qoʻllab-quvvatlovchilar: {total}.',
    },
    'uz-Cyrl': {
      title: 'Эрта тинглаш: кунлик сотув',
      body: '«{title}»: охирги суткада {count} та харид ({amount} сўм). Жами қўллаб-қувватловчилар: {total}.',
    },
    ru: {
      title: 'Ранний доступ: продажи за день',
      body: '«{title}»: {count} покупок за сутки ({amount} сум). Всего поддержавших: {total}.',
    },
    en: {
      title: 'Early access: daily sales',
      body: '"{title}": {count} purchases in the last day ({amount} UZS). Total supporters: {total}.',
    },
  },
};

const EMAIL_FOOTER: Record<Locale, string> = {
  'uz-Latn':
    'Bu xat ZoʻrNavo tomonidan avtomatik yuborildi. Bildirishnoma sozlamalarini ilovada oʻzgartirishingiz mumkin.',
  'uz-Cyrl':
    'Бу хат ZoʻrNavo томонидан автоматик юборилди. Билдиришнома созламаларини иловада ўзгартиришингиз мумкин.',
  ru: 'Это письмо отправлено ZoʻrNavo автоматически. Настройки уведомлений можно изменить в приложении.',
  en: 'This email was sent automatically by ZoʻrNavo. You can change notification settings in the app.',
};

const TRANSACTIONAL_FOOTER: Record<Locale, string> = {
  'uz-Latn': 'Bu xat ZoʻrNavo akkauntingiz xavfsizligi uchun avtomatik yuborildi. Javob yozmang.',
  'uz-Cyrl': 'Бу хат ZoʻrNavo аккаунтингиз хавфсизлиги учун автоматик юборилди. Жавоб ёзманг.',
  ru: 'Это письмо отправлено автоматически для безопасности вашего аккаунта ZoʻrNavo. Не отвечайте на него.',
  en: 'This email was sent automatically for the security of your ZoʻrNavo account. Please do not reply.',
};

const OPEN_APP: Record<Locale, string> = {
  'uz-Latn': 'Ochish',
  'uz-Cyrl': 'Очиш',
  ru: 'Открыть',
  en: 'Open',
};

export function normalizeLocale(l: string | null | undefined): Locale {
  return (LOCALES as readonly string[]).includes(l ?? '') ? (l as Locale) : 'uz-Latn';
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * ISO sana parametri (`2027-01-25` yoki `2027-01-25T10:00:00Z`) — o'qiladigan shaklga (Toshkent vaqti, o'zbekcha oy
 * nomlari ICU'siz — @zornavo/shared): "25-yanvar, 2027", "25 января 2027", "25 January 2027". Faqat sana — UTC kun.
 */
export function formatParamValue(v: unknown, locale?: Locale): string {
  const s = String(v);
  if (!locale || !ISO_DATE.test(s)) return s;
  const d = new Date(s.length === 10 ? `${s}T12:00:00Z` : s);
  return Number.isNaN(d.getTime()) ? s : formatDate(d, locale);
}

export function interpolate(
  tpl: string,
  params: Record<string, unknown> | null | undefined,
  locale?: Locale,
): string {
  return tpl.replace(/\{(\w+)\}/g, (_m, k: string) => {
    const v = params?.[k];
    return v === undefined || v === null ? '' : formatParamValue(v, locale).slice(0, 300);
  });
}

/** Matn (push/SMS): noma'lum kalit — umumiy "system" matni. */
export function renderText(
  titleKey: string,
  locale: string | null | undefined,
  params?: Record<string, unknown> | null,
): Text {
  const set = TEMPLATES[titleKey] ?? TEMPLATES['notifications.system'];
  const loc = normalizeLocale(locale);
  const t = set[loc];
  return {
    title: interpolate(t.title, params, loc).slice(0, 120),
    body: interpolate(t.body, params, loc).slice(0, 1000),
  };
}

const HTML_ESCAPE: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => HTML_ESCAPE[c]);

/**
 * Email (HTML + matn). Barcha qiymatlar escape qilinadi — foydalanuvchi matni HTML sifatida talqin qilinmaydi.
 * Havola faqat https/http (yoki ilova ichidagi yo'l — sayt manziliga qo'shiladi).
 */
/** Email sarlavhasidagi lockup (`build-logo-assets.py` → `apps/web/public/brand/lockup-email@2x.png`, 326×80, @2x). */
export const EMAIL_LOCKUP = { path: '/brand/lockup-email@2x.png', width: 163, height: 40 } as const;

/** Lockup rasmining to'liq manzili: sayt manzili (`PUBLIC_WEB_URL`) + statik fayl yo'li. */
export const emailLogoUrl = (webUrl: string) => `${webUrl.replace(/\/+$/, '')}${EMAIL_LOCKUP.path}`;

/**
 * Xat (4 tilda). HTML sarlavhasida — brend lockupi (PNG: email klientlari SVG ko'rsatmaydi; rasm o'chiq bo'lsa
 * `alt` = brend nomi oltin matn bo'lib chiqadi), matnli qismda — oddiy nom. `webUrl` — sayt manzili
 * (`PUBLIC_WEB_URL`), bo'lmasa `https://zornavo.com`.
 */
export function renderEmail(
  titleKey: string,
  locale: string | null | undefined,
  params: Record<string, unknown> | null | undefined,
  link: string | null,
  opts: { transactional?: boolean; webUrl?: string } = {},
): { subject: string; text: string; html: string } {
  const loc = normalizeLocale(locale);
  const footer = (opts.transactional ? TRANSACTIONAL_FOOTER : EMAIL_FOOTER)[loc];
  const { title, body } = renderText(titleKey, loc, params);
  const safeLink = link && /^https?:\/\//i.test(link) ? link : null;
  const text = [title, '', body, ...(safeLink ? ['', safeLink] : []), '', '—', footer].join('\n');
  const button = safeLink
    ? `<p style="margin:24px 0"><a href="${escapeHtml(safeLink)}" style="background:${colors.accent.DEFAULT};color:${colors.accent.onAccent};padding:12px 20px;border-radius:12px;text-decoration:none;font-weight:600">${escapeHtml(OPEN_APP[loc])}</a></p>`
    : '';
  const webUrl =
    opts.webUrl && /^https?:\/\//i.test(opts.webUrl) ? opts.webUrl : `https://${brand.domain}`;
  const { width, height } = EMAIL_LOCKUP;
  const logo = `<img src="${escapeHtml(emailLogoUrl(webUrl))}" width="${width}" height="${height}" alt="${escapeHtml(brand.name)}" style="display:block;width:${width}px;height:${height}px;border:0;outline:none;text-decoration:none;color:${colors.accent.DEFAULT};font-weight:900;font-size:22px;line-height:${height}px">`;
  const html = `<!doctype html><html lang="${loc}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:${colors.bg.primary};color:${colors.text.primary};font-family:Inter,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${colors.bg.primary}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 0 20px 4px"><a href="${escapeHtml(webUrl)}" style="display:inline-block;text-decoration:none">${logo}</a></td></tr></table>
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:${colors.bg.secondary};border-radius:16px;padding:32px">
<tr><td><h1 style="font-size:20px;margin:0 0 8px">${escapeHtml(title)}</h1>
<p style="font-size:15px;line-height:1.6;color:${colors.text.secondary};white-space:pre-line">${escapeHtml(body)}</p>${button}
<p style="font-size:12px;color:${colors.text.muted};margin-top:32px">${escapeHtml(footer)}</p></td></tr></table></td></tr></table></body></html>`;
  return { subject: title, text, html };
}
