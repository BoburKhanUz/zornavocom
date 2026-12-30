/**
 * API xato kodlari → foydalanuvchi matni (uz-Latn, ru, en). uz-Cyrl — `api-errors.uz-Cyrl.ts`
 * (uz-Latn'dan generatsiya qilinadi: `pnpm --filter @zornavo/i18n-tools i18n:gen`).
 *
 * Ro'yxat API manba kodidan avtomatik yig'iladigan kodlar bilan CI'da solishtiriladi
 * (packages/i18n-tools/test/api-error-codes.test.ts): API yangi kod qaytarsa — shu yerga matn qo'shilishi shart.
 * Klientlar (web, mobil, studio, admin) bu lug'atni o'z `apiErrors` nomlar maydoniga qo'shadi; ilovaga xos
 * aniqroq matn bo'lsa, ilova lug'ati ustun turadi. Noma'lum kod — umumiy xato matni (`apiErrorFallback`).
 */
import { apiErrorMessagesUzCyrl } from './api-errors.uz-Cyrl';

/** [uz-Latn, ru, en] */
const T = {
  PRESALE_DISABLED: [
    'Erta tinglash hozircha yoqilmagan',
    'Ранний доступ пока не включён',
    'Early listening is not enabled yet',
  ],
  PRESALE_NOT_FOUND: [
    'Erta tinglash topilmadi',
    'Предпрослушивание не найдено',
    'Early listening release not found',
  ],
  PRESALE_NOT_LIVE: [
    'Erta tinglash hozir sotuvda emas',
    'Ранний доступ сейчас не продаётся',
    'Early listening is not on sale right now',
  ],
  PRESALE_ALREADY_PURCHASED: [
    'Siz bu relizni allaqachon sotib olgansiz',
    'Вы уже купили этот релиз',
    'You have already bought this release',
  ],
  PRESALE_PRICE_OUT_OF_RANGE: [
    'Narx ruxsat etilgan oraliqdan tashqarida',
    'Цена вне допустимого диапазона',
    'The price is outside the allowed range',
  ],
  PRESALE_SELF_PURCHASE: [
    'O‘z relizingizni sotib olib bo‘lmaydi',
    'Нельзя купить собственный релиз',
    'You can’t buy your own release',
  ],
  PRESALE_CHANNEL_DISABLED: [
    'Bu qurilmada sotib olish mavjud emas',
    'Покупка на этом устройстве недоступна',
    'Purchasing isn’t available on this device',
  ],
  PRESALE_WINDOW_INVALID: [
    'Sotuv va premyera sanalari noto‘g‘ri',
    'Неверные даты продажи и премьеры',
    'The sale and premiere dates are invalid',
  ],
  PRESALE_NOT_EDITABLE: [
    'Erta tinglashni hozir o‘zgartirib bo‘lmaydi',
    'Ранний доступ сейчас нельзя изменить',
    'Early listening can’t be changed right now',
  ],
  PRESALE_RIGHTS_REQUIRED: [
    'Huquqlar kafolatini tasdiqlang',
    'Подтвердите гарантию прав',
    'Please confirm the rights warranty',
  ],
  PRESALE_EXISTS: [
    'Bu reliz uchun erta tinglash allaqachon yaratilgan',
    'Для этого релиза ранний доступ уже создан',
    'Early listening already exists for this release',
  ],
  PRESALE_VELOCITY_LIMIT: [
    'Juda ko‘p xarid urinishi. Birozdan keyin qayta urinib ko‘ring',
    'Слишком много попыток покупки. Попробуйте позже',
    'Too many purchase attempts. Please try again later',
  ],
  PRESALE_PAY_MORE_DISABLED: [
    'Bu relizda qo‘shimcha to‘lov o‘chirilgan',
    'Доплата для этого релиза отключена',
    'Paying more is turned off for this release',
  ],
  PRESALE_PAY_MORE_TOO_HIGH: [
    'Qo‘shimcha summa juda katta',
    'Слишком большая сумма доплаты',
    'The extra amount is too high',
  ],
  PRESALE_RELEASE_NOT_ELIGIBLE: [
    'Bu reliz erta tinglash uchun mos emas',
    'Этот релиз не подходит для раннего доступа',
    'This release isn’t eligible for early listening',
  ],
  PRESALE_LABEL_APPROVAL_REQUIRED: [
    'Leybl tasdig‘i kutilmoqda',
    'Ожидается подтверждение лейбла',
    'Waiting for label approval',
  ],
  PRESALE_NOT_REFUNDABLE: [
    'Bu xaridni qaytarib bo‘lmaydi',
    'Эту покупку нельзя вернуть',
    'This purchase can’t be refunded',
  ],
  PRESALE_NOT_RESTORABLE: [
    'Bu xaridni tiklab bo‘lmaydi',
    'Эту покупку нельзя восстановить',
    'This purchase can’t be restored',
  ],
  PRESALE_STORE_NOT_CONFIGURED: [
    'Ilova do‘koni orqali to‘lov sozlanmagan',
    'Оплата через магазин приложений не настроена',
    'App store payments are not configured',
  ],
  PRESALE_STORE_VERIFICATION_FAILED: [
    'Xaridni tasdiqlab bo‘lmadi',
    'Не удалось подтвердить покупку',
    'We couldn’t verify the purchase',
  ],
  PRESALE_STORE_PRODUCT_MISMATCH: [
    'Xarid boshqa mahsulotga tegishli',
    'Покупка относится к другому товару',
    'The purchase is for a different product',
  ],
  PRESALE_TRANSACTION_USED: [
    'Bu xarid allaqachon ishlatilgan',
    'Эта покупка уже использована',
    'This purchase has already been used',
  ],
  PRESALE_PREVIEW_NOT_READY: [
    'Parcha hali tayyor emas',
    'Фрагмент ещё не готов',
    'The preview isn’t ready yet',
  ],
  STREAM_KEY_TOKEN_INVALID: [
    'Tinglash sessiyasi eskirdi — qayta urinib ko‘ring',
    'Сессия прослушивания устарела — попробуйте снова',
    'Your listening session expired — please try again',
  ],
  STREAM_KEY_RATE_LIMITED: [
    'Juda ko‘p so‘rov. Birozdan keyin qayta urinib ko‘ring',
    'Слишком много запросов. Попробуйте позже',
    'Too many requests. Please try again later',
  ],
  STREAM_CONCURRENCY_LIMIT: [
    'Bu trek boshqa qurilmalarda tinglanmoqda. Ulardan birini to‘xtating',
    'Трек уже слушают на других устройствах. Остановите одно из них',
    'This track is playing on other devices. Stop one of them first',
  ],
  EXPORT_EXPIRED: [
    'Eksport havolasi muddati tugagan — yangisini so‘rang',
    'Срок действия архива истёк — запросите новый',
    'This export has expired — please request a new one',
  ],
  REPORT_RATE_LIMITED: [
    'Juda ko‘p shikoyat yuborildi. Keyinroq urinib ko‘ring',
    'Слишком много жалоб. Попробуйте позже',
    'Too many reports. Please try again later',
  ],
  REPORT_OWN_CONTENT: [
    'O‘z kontentingizga shikoyat qilib bo‘lmaydi',
    'Нельзя пожаловаться на собственный контент',
    'You can’t report your own content',
  ],
  SUPPORT_RATE_LIMITED: [
    'Bugun juda ko‘p murojaat yuborildi. Ertaga urinib ko‘ring',
    'Сегодня отправлено слишком много обращений. Попробуйте завтра',
    'You’ve sent too many requests today. Please try again tomorrow',
  ],
  SUPPORT_TOO_MANY_OPEN: [
    'Ochiq murojaatlaringiz juda ko‘p — avval mavjudlariga javob kuting',
    'Слишком много открытых обращений — дождитесь ответа на текущие',
    'You have too many open requests — please wait for a reply to the existing ones',
  ],
  PLAYLIST_HIDDEN_BY_MODERATION: [
    'Pleylist moderator tomonidan yopilgan va uni ochiq qilib bo‘lmaydi',
    'Плейлист скрыт модератором и не может быть открыт',
    'This playlist was hidden by a moderator and can’t be made public',
  ],
  ACCOUNT_BLOCKED: [
    'Akkaunt bloklangan. Qo‘llab-quvvatlash xizmatiga murojaat qiling',
    'Аккаунт заблокирован. Обратитесь в поддержку',
    'Your account is blocked. Please contact support',
  ],
  ACCOUNT_DELETED: ['Akkaunt o‘chirilgan', 'Аккаунт удалён', 'This account has been deleted'],
  ACCOUNT_DELETION_PENDING: [
    'Akkauntni o‘chirish so‘rovi allaqachon yuborilgan',
    'Запрос на удаление аккаунта уже отправлен',
    'An account deletion request is already pending',
  ],
  ACCOUNT_EXISTS: [
    'Bu email bilan akkaunt mavjud. Avval o‘sha usul bilan kiring va Sozlamalarda bog‘lang',
    'Аккаунт с этим email уже существует. Войдите прежним способом и привяжите вход в настройках',
    'An account with this email already exists. Sign in the usual way and link it in Settings',
  ],
  ADVERTISER_NOT_FOUND: [
    'Reklama beruvchi topilmadi',
    'Рекламодатель не найден',
    'Advertiser not found',
  ],
  AD_NOT_STARTED: [
    'Reklama hali boshlanmagan',
    'Реклама ещё не началась',
    'The ad hasn’t started yet',
  ],
  AD_NOT_SKIPPABLE: [
    'Reklamani hozircha o‘tkazib yuborib bo‘lmaydi',
    'Рекламу пока нельзя пропустить',
    'This ad can’t be skipped yet',
  ],
  CREATIVE_VIDEO_NOT_READY: [
    'Video hali qayta ishlanmoqda — tayyor bo‘lgach tasdiqlang',
    'Видео ещё обрабатывается — одобрите, когда оно будет готово',
    'The video is still processing — approve it once it’s ready',
  ],
  CREATIVE_VIDEO_TOO_LARGE: [
    'Video fayl hajmi ruxsat etilganidan katta',
    'Видеофайл превышает допустимый размер',
    'The video file is larger than allowed',
  ],
  AD_TOKEN_INVALID: [
    'Reklama topilmadi yoki muddati o‘tgan',
    'Реклама не найдена или устарела',
    'Ad not found or expired',
  ],
  ALBUM_NOT_FOUND: ['Albom topilmadi', 'Альбом не найден', 'Album not found'],
  ALREADY_COUNTERSIGNED: [
    'Shartnoma allaqachon qarshi imzolangan',
    'Договор уже подписан второй стороной',
    'The contract has already been countersigned',
  ],
  ALREADY_LINKED: [
    'San’atkor bu leyblga allaqachon bog‘langan',
    'Артист уже привязан к этому лейблу',
    'The artist is already linked to this label',
  ],
  ALREADY_MEMBER: [
    'Foydalanuvchi allaqachon jamoada',
    'Пользователь уже в команде',
    'This user is already a team member',
  ],
  ALREADY_PARTNER: [
    'Sizda allaqachon san’atkor profili bor',
    'У вас уже есть профиль артиста',
    'You already have an artist profile',
  ],
  ALREADY_PREMIUM: [
    'Sizda allaqachon faol Premium bor',
    'У вас уже есть активный Premium',
    'You already have an active Premium subscription',
  ],
  ALREADY_REVERTED: [
    'O‘zgarish allaqachon qaytarilgan',
    'Изменение уже отменено',
    'This change has already been reverted',
  ],
  APPLE_NOT_CONFIGURED: [
    'Apple orqali kirish hozircha mavjud emas',
    'Вход через Apple пока недоступен',
    'Sign in with Apple is not available yet',
  ],
  APPLE_UNAVAILABLE: [
    'Apple orqali kirish vaqtincha ishlamayapti',
    'Вход через Apple временно недоступен',
    'Sign in with Apple is temporarily unavailable',
  ],
  APPLICANT_DELETED: [
    'Ariza egasi akkauntini o‘chirgan',
    'Автор заявки удалил аккаунт',
    'The applicant has deleted their account',
  ],
  APPLICATION_EXISTS: [
    'Sizda ko‘rib chiqilayotgan ariza bor',
    'У вас уже есть заявка на рассмотрении',
    'You already have an application under review',
  ],
  APPLICATION_NOT_EDITABLE: [
    'Arizani faqat “tuzatish kerak” holatida o‘zgartirish mumkin',
    'Заявку можно изменить только в статусе «нужны исправления»',
    'The application can only be edited when changes are requested',
  ],
  APPLICATION_NOT_OPEN: [
    'Ariza ko‘rib chiqish holatida emas',
    'Заявка не находится на рассмотрении',
    'The application is not under review',
  ],
  APPROVAL_ACTION_UNSUPPORTED: [
    'Bu amal integratsiyalar sahifasi orqali bajariladi',
    'Это действие выполняется на странице интеграций',
    'This action is done on the Integrations page',
  ],
  APPROVAL_DUPLICATE: [
    'Bu amal bo‘yicha tasdiq so‘rovi allaqachon kutilmoqda',
    'Запрос на подтверждение этого действия уже ожидает',
    'An approval request for this action is already pending',
  ],
  APPROVAL_EXPIRED: [
    'Tasdiq so‘rovi muddati o‘tgan',
    'Срок запроса на подтверждение истёк',
    'The approval request has expired',
  ],
  APPROVAL_NOT_PENDING: [
    'So‘rov allaqachon ko‘rib chiqilgan',
    'Запрос уже рассмотрен',
    'The request has already been reviewed',
  ],
  ARTIST_NOT_CLAIMABLE: [
    'Bu san’atkor sahifasiga da’vo qilib bo‘lmaydi',
    'Эту страницу артиста нельзя запросить',
    'This artist page cannot be claimed',
  ],
  ARTIST_NOT_FOUND: ['San’atkor topilmadi', 'Артист не найден', 'Artist not found'],
  ARTIST_NOT_ON_TRACK: [
    'San’atkor bu trekda ishtirok etmagan',
    'Артист не участвует в этом треке',
    'The artist is not credited on this track',
  ],
  ARTIST_OWNER_REQUIRED: [
    'Taklifni faqat san’atkor profili egasi qabul qiladi',
    'Приглашение может принять только владелец профиля артиста',
    'Only the artist profile owner can accept the invitation',
  ],
  ARTIST_REQUIRED: ['San’atkorni tanlang', 'Выберите артиста', 'Select an artist'],
  ASSET_INVALID: [
    'Fayl topilmadi yoki mos emas',
    'Файл не найден или не подходит',
    'File not found or not suitable',
  ],
  ASSET_NOT_READY: [
    'Fayl hali yuklanmagan',
    'Файл ещё не загружен',
    'The file has not been uploaded yet',
  ],
  ASSIGNEE_NOT_STAFF: [
    'Faqat xodimga biriktirish mumkin',
    'Назначить можно только сотрудника',
    'Can only be assigned to a staff member',
  ],
  ATTACHMENT_TYPE_NOT_ALLOWED: [
    'Bu turdagi faylni biriktirib bo‘lmaydi (PDF yoki rasm)',
    'Этот тип файла прикрепить нельзя (PDF или изображение)',
    'This file type can’t be attached (PDF or image)',
  ],
  ATTACHMENT_TOO_LARGE: ['Fayl juda katta', 'Файл слишком большой', 'The file is too large'],
  ATTACHMENTS_TOO_MANY: [
    'Ilovalar soni juda ko‘p',
    'Слишком много вложений',
    'Too many attachments',
  ],
  UPLOAD_TYPE_MISMATCH: [
    'Fayl mazmuni uning turiga mos emas — boshqa fayl tanlang',
    'Содержимое файла не соответствует его типу — выберите другой файл',
    'The file’s content doesn’t match its type — please choose another file',
  ],
  USERNAME_TAKEN: [
    'Bu foydalanuvchi nomi band',
    'Это имя пользователя уже занято',
    'This username is taken',
  ],
  USERNAME_RESERVED: [
    'Bu nomni ishlatib bo‘lmaydi — boshqasini tanlang',
    'Это имя использовать нельзя — выберите другое',
    'This username can’t be used — please choose another',
  ],
  USERNAME_CHANGE_COOLDOWN: [
    'Foydalanuvchi nomini hozircha o‘zgartirib bo‘lmaydi — keyinroq urinib ko‘ring',
    'Имя пользователя пока нельзя изменить — попробуйте позже',
    'You can’t change your username yet — please try again later',
  ],
  USERNAME_RATE_LIMITED: [
    'Juda ko‘p tekshiruv — biroz kuting',
    'Слишком много проверок — подождите немного',
    'Too many checks — please wait a moment',
  ],
  ATTACHMENT_INVALID: [
    'Ilova qilingan fayl topilmadi yoki yuklanmagan',
    'Вложение не найдено или не загружено',
    'Attachment not found or not uploaded',
  ],
  AUDIO_NOT_READY: ['Audio hali tayyor emas', 'Аудио ещё не готово', 'The audio is not ready yet'],
  AVAILABILITY_WINDOW_INVALID: [
    'Tugash vaqti boshlanish vaqtidan keyin bo‘lishi kerak',
    'Время окончания должно быть позже начала',
    'The end time must be after the start time',
  ],
  BAD_REQUEST: ['So‘rov noto‘g‘ri', 'Некорректный запрос', 'Invalid request'],
  BILLING_FREE_MODE: [
    'Hozir hamma uchun bepul — to‘lov talab qilinmaydi',
    'Сейчас всё бесплатно — оплата не требуется',
    'Everything is free right now — no payment needed',
  ],
  BILLING_PROVIDER_DISABLED: [
    'Bu to‘lov usuli hozir mavjud emas',
    'Этот способ оплаты сейчас недоступен',
    'This payment method is currently unavailable',
  ],
  CAMPAIGN_NOT_CANCELLABLE: [
    'Yuborilayotgan kampaniyani bekor qilib bo‘lmaydi',
    'Отправляемую кампанию нельзя отменить',
    'A campaign that is being sent cannot be cancelled',
  ],
  CAMPAIGN_NOT_EDITABLE: [
    'Faqat qoralamani tahrirlash mumkin',
    'Редактировать можно только черновик',
    'Only drafts can be edited',
  ],
  CAMPAIGN_NOT_SCHEDULABLE: [
    'Kampaniya allaqachon yuborilgan yoki bekor qilingan',
    'Кампания уже отправлена или отменена',
    'The campaign has already been sent or cancelled',
  ],
  CANNOT_FOLLOW_SELF: [
    'O‘zingizga obuna bo‘lib bo‘lmaydi',
    'Нельзя подписаться на самого себя',
    'You cannot follow yourself',
  ],
  CAPTCHA_REQUIRED: [
    'Robot emasligingizni tasdiqlang',
    'Подтвердите, что вы не робот',
    'Please confirm you are not a robot',
  ],
  CARD_BIND_NOT_FOUND: [
    'Karta biriktirish sessiyasi topilmadi yoki muddati o‘tgan',
    'Сессия привязки карты не найдена или устарела',
    'The card linking session was not found or has expired',
  ],
  CARD_TOKENS_DISABLED: [
    'Kartani saqlash hozir mavjud emas',
    'Сохранение карты сейчас недоступно',
    'Saving cards is currently unavailable',
  ],
  CLAIM_EXISTS: [
    'Bu sahifaga da’vo allaqachon yuborilgan',
    'Запрос на эту страницу уже отправлен',
    'A claim for this page has already been submitted',
  ],
  CLAIM_NOT_PENDING: [
    'Da’vo allaqachon ko‘rib chiqilgan',
    'Запрос уже рассмотрен',
    'The claim has already been reviewed',
  ],
  CODE_TAKEN: ['Bu kod band', 'Этот код уже занят', 'This code is already taken'],
  COLLECTION_NOT_FOUND: ['To‘plam topilmadi', 'Подборка не найдена', 'Collection not found'],
  COMMENTS_BANNED: [
    'Sizga izoh yozish cheklangan',
    'Вам ограничено писать комментарии',
    'You are not allowed to comment',
  ],
  COMMENTS_DISABLED: [
    'Bu trekda izohlar o‘chirilgan',
    'Комментарии к этому треку отключены',
    'Comments are turned off for this track',
  ],
  COMMENT_NOT_MODERATABLE: [
    'Bu izoh holatini o‘zgartirib bo‘lmaydi',
    'Статус этого комментария нельзя изменить',
    'This comment’s status cannot be changed',
  ],
  COMMENT_PROFANITY: [
    'Izohda taqiqlangan so‘zlar bor',
    'В комментарии есть запрещённые слова',
    'Your comment contains prohibited words',
  ],
  COMMENT_RATE_LIMIT: [
    'Juda ko‘p izoh. Birozdan keyin urinib ko‘ring',
    'Слишком много комментариев. Попробуйте позже',
    'Too many comments. Please try again later',
  ],
  COMMENT_REMOVED: [
    'Izoh moderator tomonidan o‘chirilgan',
    'Комментарий удалён модератором',
    'The comment was removed by a moderator',
  ],
  CONFLICT: [
    'Ma’lumot boshqa yozuv bilan to‘qnashdi. Sahifani yangilang',
    'Данные конфликтуют с другой записью. Обновите страницу',
    'This conflicts with another record. Please refresh',
  ],
  CONTRACT_ALREADY_SIGNED: [
    'Shartnoma allaqachon imzolangan',
    'Договор уже подписан',
    'The contract is already signed',
  ],
  CONTRACT_TEXT_CHANGED: [
    'Shartnoma matni o‘zgargan — qaytadan boshlang',
    'Текст договора изменился — начните заново',
    'The contract text has changed — please start again',
  ],
  CONTRACT_TEXT_INTEGRITY: [
    'Shartnoma matnini tekshirib bo‘lmadi. Qo‘llab-quvvatlashga murojaat qiling',
    'Не удалось проверить текст договора. Обратитесь в поддержку',
    'The contract text could not be verified. Please contact support',
  ],
  CONTRACT_VERSION_NOT_CURRENT: [
    'Bu versiya hozir kuchda emas — amaldagi versiyani imzolang',
    'Эта версия больше не действует — подпишите актуальную',
    'This version is no longer current — please sign the latest one',
  ],
  CREATIVE_ASSET_REQUIRED: [
    'Tasdiqlash uchun avval kreativ faylini yuklang',
    'Чтобы одобрить, сначала загрузите файл креатива',
    'Upload the creative file before approving it',
  ],
  CSRF_INVALID: [
    'Sessiya eskirgan. Sahifani yangilang',
    'Сессия устарела. Обновите страницу',
    'Your session is out of date. Please refresh the page',
  ],
  DATA_EXPORT_COOLDOWN: [
    'Ma’lumotlar eksportini keyinroq so‘rang',
    'Запросите экспорт данных позже',
    'Please request a data export later',
  ],
  DATA_EXPORT_IN_PROGRESS: [
    'Eksport so‘rovi allaqachon jarayonda',
    'Запрос на экспорт уже обрабатывается',
    'An export request is already in progress',
  ],
  DEVICE_BLOCKED: [
    'Bu qurilma bloklangan',
    'Это устройство заблокировано',
    'This device is blocked',
  ],
  DEVICE_ID_REQUIRED: [
    'Qurilmani aniqlab bo‘lmadi. Ilovani qayta ishga tushiring',
    'Не удалось определить устройство. Перезапустите приложение',
    'The device could not be identified. Please restart the app',
  ],
  DOWNLOAD_REVOKED: [
    'Yuklab olish muddati tugagan — qayta yuklab oling',
    'Срок загрузки истёк — скачайте заново',
    'The download has expired — please download again',
  ],
  DUPLICATE_TRACK: [
    'Trek ro‘yxatda takrorlangan',
    'Трек повторяется в списке',
    'The track is listed twice',
  ],
  DUPLICATE_TRACKS: ['Treklar takrorlangan', 'Треки повторяются', 'Some tracks are duplicated'],
  EARLY_ACCESS_AFTER_RELEASE: [
    'Erta kirish reliz vaqtidan oldin bo‘lishi kerak',
    'Ранний доступ должен начинаться до релиза',
    'Early access must start before the release',
  ],
  EARLY_ACCESS_REQUIRES_RELEASE_AT: [
    'Erta kirish uchun reliz vaqtini belgilang',
    'Для раннего доступа укажите время релиза',
    'Set a release time to enable early access',
  ],
  EMAIL_IN_USE: [
    'Bu email boshqa akkauntga bog‘langan',
    'Этот email привязан к другому аккаунту',
    'This email is linked to another account',
  ],
  EMAIL_NOT_VERIFIED: [
    'Email manzil tasdiqlanmagan. Pochtangizdagi havolani oching',
    'Email не подтверждён. Откройте ссылку из письма',
    'Your email is not verified. Open the link we sent you',
  ],
  EMAIL_TOKEN_UNAVAILABLE: [
    'Xizmat vaqtincha mavjud emas. Keyinroq urinib ko‘ring',
    'Сервис временно недоступен. Попробуйте позже',
    'The service is temporarily unavailable. Please try again later',
  ],
  ERROR: [
    'Nimadir xato ketdi. Qayta urinib ko‘ring',
    'Что-то пошло не так. Попробуйте ещё раз',
    'Something went wrong. Please try again',
  ],
  EXPLICIT_CONTENT_HIDDEN: [
    '18+ kontent sozlamalarda yashirilgan',
    '18+ контент скрыт в настройках',
    '18+ content is hidden in your settings',
  ],
  EXPORT_NOT_APPROVED: [
    'Eksport hali tasdiqlanmagan',
    'Экспорт ещё не одобрен',
    'The export has not been approved yet',
  ],
  EXPORT_NOT_READY: [
    'Eksport fayli hali tayyor emas',
    'Файл экспорта ещё не готов',
    'The export file is not ready yet',
  ],
  FILE_TOO_LARGE: ['Fayl hajmi juda katta', 'Файл слишком большой', 'The file is too large'],
  FLAG_EXISTS: [
    'Bu kalitli bayroq mavjud',
    'Флаг с таким ключом уже существует',
    'A flag with this key already exists',
  ],
  FORBIDDEN: [
    'Bu amal uchun ruxsatingiz yo‘q',
    'Недостаточно прав для этого действия',
    'You don’t have permission to do this',
  ],
  FOUR_EYES_SELF: [
    'O‘z so‘rovingizni o‘zingiz tasdiqlay olmaysiz',
    'Нельзя подтвердить собственный запрос',
    'You can’t approve your own request',
  ],
  GENRE_NOT_FOUND: ['Janr topilmadi', 'Жанр не найден', 'Genre not found'],
  GOOGLE_NOT_CONFIGURED: [
    'Google orqali kirish hozircha mavjud emas',
    'Вход через Google пока недоступен',
    'Sign in with Google is not available yet',
  ],
  HOLD_ALREADY_RESOLVED: [
    'To‘xtatib turish allaqachon hal qilingan',
    'Удержание уже снято',
    'The hold has already been resolved',
  ],
  HTML_NOT_ALLOWED: [
    'HTML teglar qabul qilinmaydi — oddiy matn yoki markdown yozing',
    'HTML-теги не допускаются — используйте обычный текст или markdown',
    'HTML tags are not allowed — use plain text or markdown',
  ],
  IDEMPOTENCY_CONFLICT: [
    'So‘rov takrorlandi. Sahifani yangilab, qayta urinib ko‘ring',
    'Запрос повторён. Обновите страницу и попробуйте снова',
    'Duplicate request. Please refresh and try again',
  ],
  IDEMPOTENCY_IN_PROGRESS: [
    'So‘rov bajarilmoqda, birozdan keyin qayta urinib ko‘ring',
    'Запрос выполняется, попробуйте чуть позже',
    'Your request is in progress, please try again shortly',
  ],
  IDENTITY_IN_USE: [
    'Bu kirish usuli boshqa akkauntga bog‘langan',
    'Этот способ входа привязан к другому аккаунту',
    'This sign-in method is linked to another account',
  ],
  IMPORT_BAD_HEADER: [
    'Faylda majburiy ustunlar yo‘q',
    'В файле нет обязательных столбцов',
    'The file is missing required columns',
  ],
  IMPORT_EMPTY: ['Fayl bo‘sh', 'Файл пуст', 'The file is empty'],
  IMPORT_TOO_LARGE: [
    'Bir importda ko‘pi bilan 5000 qator',
    'Не более 5000 строк за один импорт',
    'Up to 5,000 rows per import',
  ],
  INSUFFICIENT_BALANCE: [
    'Balans yetarli emas',
    'Недостаточно средств на балансе',
    'Insufficient balance',
  ],
  INTEGRATION_APPROVAL_PENDING: [
    'Bu integratsiya uchun tasdiq kutilayotgan so‘rov bor',
    'По этой интеграции уже есть запрос на подтверждение',
    'There is a pending approval request for this integration',
  ],
  INTEGRATION_NOT_FOUND: [
    'Integratsiya topilmadi',
    'Интеграция не найдена',
    'Integration not found',
  ],
  INTEGRATION_READ_ONLY: [
    'Bu integratsiya faqat server orqali sozlanadi',
    'Эта интеграция настраивается только на сервере',
    'This integration can only be configured on the server',
  ],
  INTERNAL_ERROR: [
    'Serverda xatolik yuz berdi. Birozdan keyin qayta urinib ko‘ring',
    'Ошибка на сервере. Попробуйте чуть позже',
    'A server error occurred. Please try again shortly',
  ],
  INVALID_ACCESS_TOKEN: [
    'Sessiya tugagan. Qaytadan kiring',
    'Сессия истекла. Войдите снова',
    'Your session has expired. Please sign in again',
  ],
  INVALID_APPLE_TOKEN: [
    'Apple orqali kirib bo‘lmadi. Qayta urinib ko‘ring',
    'Не удалось войти через Apple. Попробуйте снова',
    'Sign in with Apple failed. Please try again',
  ],
  INVALID_AVATAR_ASSET: [
    'Rasm topilmadi yoki hali yuklanmagan',
    'Изображение не найдено или ещё не загружено',
    'Image not found or not uploaded yet',
  ],
  COVER_NOT_READY: [
    'Muqova hali qayta ishlanmoqda. Birozdan keyin saqlang',
    'Обложка ещё обрабатывается. Сохраните чуть позже',
    'The cover is still being processed. Save again in a moment',
  ],
  INVALID_COVER_ASSET: [
    'Muqova fayli topilmadi yoki hali yuklanmagan',
    'Обложка не найдена или ещё не загружена',
    'Cover image not found or not uploaded yet',
  ],
  INVALID_CREDENTIALS: [
    'Email yoki parol noto‘g‘ri',
    'Неверный email или пароль',
    'Incorrect email or password',
  ],
  INVALID_CURSOR: [
    'Ro‘yxat eskirgan. Sahifani yangilang',
    'Список устарел. Обновите страницу',
    'The list is out of date. Please refresh',
  ],
  INVALID_EMAIL_TOKEN: [
    'Havola noto‘g‘ri yoki muddati tugagan',
    'Ссылка недействительна или устарела',
    'The link is invalid or has expired',
  ],
  INVALID_GOOGLE_TOKEN: [
    'Google orqali kirib bo‘lmadi. Qayta urinib ko‘ring',
    'Не удалось войти через Google. Попробуйте снова',
    'Sign in with Google failed. Please try again',
  ],
  INVALID_IDEMPOTENCY_KEY: [
    'So‘rov noto‘g‘ri. Sahifani yangilang',
    'Некорректный запрос. Обновите страницу',
    'Invalid request. Please refresh the page',
  ],
  INVALID_INTEGRATION_VALUE: [
    'Ba’zi qiymatlar noto‘g‘ri',
    'Некоторые значения неверны',
    'Some values are invalid',
  ],
  INVALID_KEY: ['Kalit formati noto‘g‘ri', 'Неверный формат ключа', 'Invalid key format'],
  INVALID_REFRESH_TOKEN: [
    'Sessiya tugagan. Qaytadan kiring',
    'Сессия истекла. Войдите снова',
    'Your session has expired. Please sign in again',
  ],
  INVALID_SCHEDULE: [
    'Rejalashtirish vaqti kelajakda bo‘lishi kerak',
    'Время публикации должно быть в будущем',
    'The scheduled time must be in the future',
  ],
  INVALID_SETTING_VALUE: [
    'Sozlama qiymati noto‘g‘ri',
    'Неверное значение настройки',
    'Invalid setting value',
  ],
  INVALID_SIGNATURE: ['Imzo noto‘g‘ri', 'Неверная подпись', 'Invalid signature'],
  INVALID_STATUS: [
    'Bu holatda amalni bajarib bo‘lmaydi',
    'Действие недоступно в этом статусе',
    'This action isn’t available in the current status',
  ],
  INVALID_TARGET: ['Havola manzili noto‘g‘ri', 'Неверный адрес ссылки', 'Invalid link target'],
  INVALID_TELEGRAM_HASH: [
    'Telegram orqali kirib bo‘lmadi. Qayta urinib ko‘ring',
    'Не удалось войти через Telegram. Попробуйте снова',
    'Telegram sign-in failed. Please try again',
  ],
  INVALID_WINDOW: [
    'Tugash vaqti boshlanish vaqtidan keyin bo‘lishi kerak',
    'Время окончания должно быть позже начала',
    'The end time must be after the start time',
  ],
  INVITATION_EXISTS: [
    'Taklif allaqachon yuborilgan',
    'Приглашение уже отправлено',
    'An invitation has already been sent',
  ],
  INVITATION_EXPIRED: [
    'Taklif muddati tugagan',
    'Срок приглашения истёк',
    'The invitation has expired',
  ],
  INVITATION_NOT_FOR_YOU: [
    'Bu taklif boshqa foydalanuvchiga yuborilgan',
    'Это приглашение адресовано другому пользователю',
    'This invitation was sent to another user',
  ],
  INVITATION_NOT_PENDING: [
    'Taklif allaqachon yopilgan',
    'Приглашение уже закрыто',
    'The invitation is no longer open',
  ],
  INVITE_INVALID: [
    'Taklif yaroqsiz yoki muddati o‘tgan',
    'Приглашение недействительно или устарело',
    'The invitation is invalid or has expired',
  ],
  IP_ALLOWLIST_EMPTY: [
    'Avval ro‘yxatga kamida bitta manzil qo‘shing',
    'Сначала добавьте в список хотя бы один адрес',
    'Add at least one address to the list first',
  ],
  IP_ALLOWLIST_EXISTS: [
    'Bu manzil ro‘yxatda bor',
    'Этот адрес уже в списке',
    'This address is already on the list',
  ],
  IP_NOT_ALLOWED: [
    'Bu IP manzildan kirish taqiqlangan',
    'Доступ с этого IP-адреса запрещён',
    'Access from this IP address is not allowed',
  ],
  ISRC_CONFLICT: [
    'Bu ISRC boshqa trekda ishlatilgan',
    'Этот ISRC уже используется другим треком',
    'This ISRC is already used by another track',
  ],
  JOB_NOT_FAILED: [
    'Vazifa xato holatida emas',
    'Задача не в статусе ошибки',
    'The job has not failed',
  ],
  LABEL_SUSPENDED: [
    'Leybl faoliyati to‘xtatilgan',
    'Работа лейбла приостановлена',
    'The label is suspended',
  ],
  LAST_IDENTITY: [
    'Oxirgi kirish usulini o‘chirib bo‘lmaydi',
    'Нельзя удалить последний способ входа',
    'You can’t remove your last sign-in method',
  ],
  LAST_OWNER: [
    'Leyblda kamida bitta egasi qolishi kerak',
    'У лейбла должен остаться хотя бы один владелец',
    'The label must keep at least one owner',
  ],
  LAST_SUPER_ADMIN: [
    'Oxirgi super adminni o‘chirib bo‘lmaydi',
    'Нельзя удалить последнего суперадмина',
    'You can’t remove the last super admin',
  ],
  LEGAL_DOCUMENT_NOT_FOUND: ['Hujjat topilmadi', 'Документ не найден', 'Document not found'],
  LEGAL_NOTICE_PERIOD: [
    'Kuchga kirish sanasi ogohlantirish muddatidan erta',
    'Дата вступления в силу раньше срока уведомления',
    'The effective date is earlier than the notice period allows',
  ],
  LINK_NOT_ALLOWED: [
    'Trek yoki reliz sizning katalogingizda emas',
    'Трек или релиз не принадлежит вашему каталогу',
    'The track or release is not in your catalog',
  ],
  LOCKOUT_PREVENTED: [
    'Joriy IP manzilingiz ro‘yxatdan chiqib qoladi — o‘zingizni bloklab qo‘yasiz',
    'Ваш текущий IP не попадёт в список — вы заблокируете себя',
    'Your current IP would not be on the list — you would lock yourself out',
  ],
  LRC_INVALID: [
    'LRC formati noto‘g‘ri: har qator [mm:ss.xx] bilan boshlanishi kerak',
    'Неверный формат LRC: каждая строка должна начинаться с [mm:ss.xx]',
    'Invalid LRC format: each line must start with [mm:ss.xx]',
  ],
  LYRICS_NOT_FOUND: ['Qo‘shiq matni topilmadi', 'Текст песни не найден', 'Lyrics not found'],
  MAIL_UNAVAILABLE: [
    'Xat yuborish vaqtincha ishlamayapti',
    'Отправка писем временно недоступна',
    'Email sending is temporarily unavailable',
  ],
  MAINTENANCE: [
    'Texnik ishlar olib borilmoqda. Birozdan keyin qayta urinib ko‘ring',
    'Идут технические работы. Попробуйте чуть позже',
    'We’re doing maintenance. Please try again shortly',
  ],
  MEMBERS_LIMIT_REACHED: [
    'Bu tarifda boshqa a’zo qo‘shib bo‘lmaydi',
    'В этом тарифе нельзя добавить больше участников',
    'You can’t add more members on this plan',
  ],
  LOGIN_REQUIRED: [
    'Davom etish uchun akkauntingizga kiring',
    'Войдите в аккаунт, чтобы продолжить',
    'Sign in to your account to continue',
  ],
  MERGE_SELF: [
    'Asosiy yozuv birlashtiriladiganlar ichida bo‘lmasin',
    'Основная запись не должна быть среди объединяемых',
    'The target can’t be one of the merged records',
  ],
  METHOD_NOT_ALLOWED: ['So‘rov noto‘g‘ri', 'Некорректный запрос', 'Invalid request'],
  MFA_ALREADY_ENABLED: ['2FA allaqachon yoqilgan', '2FA уже включена', '2FA is already enabled'],
  MFA_ENROLMENT_TOKEN_INVALID: [
    'Ulash tokeni noto‘g‘ri yoki muddati tugagan',
    'Токен подключения неверен или истёк',
    'The enrolment token is invalid or has expired',
  ],
  MFA_ENROLMENT_UNAVAILABLE: [
    'Hozir token berib bo‘lmadi. Keyinroq urinib ko‘ring',
    'Сейчас не удалось выдать токен. Попробуйте позже',
    'A token couldn’t be issued right now. Please try again later',
  ],
  MFA_INVALID_CODE: [
    'Kod noto‘g‘ri. Ilovadagi yangi kodni kiriting',
    'Неверный код. Введите новый код из приложения',
    'Incorrect code. Enter the new code from your app',
  ],
  MFA_NOT_ENABLED: ['2FA yoqilmagan', '2FA не включена', '2FA is not enabled'],
  MFA_NOT_ENROLLED: ['2FA sozlanmagan', '2FA не настроена', '2FA is not set up'],
  MFA_REQUIRED: ['2FA kodini tasdiqlang', 'Подтвердите код 2FA', 'Please confirm your 2FA code'],
  MFA_SETUP_NOT_STARTED: [
    'Sozlash muddati tugadi — qaytadan boshlang',
    'Время настройки истекло — начните заново',
    'Setup timed out — please start again',
  ],
  MISSING_DEFAULT_LOCALE: [
    'O‘zbekcha (lotin) sarlavha majburiy',
    'Заголовок на узбекском (латиница) обязателен',
    'An Uzbek (Latin) title is required',
  ],
  MODERATION_LOCKED: [
    'Bu element boshqa moderator tomonidan ko‘rib chiqilmoqda',
    'Этот элемент рассматривает другой модератор',
    'Another moderator is reviewing this item',
  ],
  MODERATION_NOT_OPEN: [
    'Element allaqachon hal qilingan',
    'Элемент уже рассмотрен',
    'This item has already been resolved',
  ],
  MODERATION_PENDING: ['Moderatsiya kutilmoqda', 'Ожидает модерации', 'Awaiting moderation'],
  MOOD_NOT_FOUND: ['Kayfiyat topilmadi', 'Настроение не найдено', 'Mood not found'],
  NOTHING_TO_RESTORE: [
    'Kontent yashirilmagan — tiklash shart emas',
    'Контент не скрыт — восстанавливать нечего',
    'The content isn’t hidden — nothing to restore',
  ],
  NOTIFICATION_TYPE_LOCKED: [
    'Tizim xabarlarini o‘chirib bo‘lmaydi',
    'Системные уведомления нельзя отключить',
    'System notifications can’t be turned off',
  ],
  NOT_AVAILABLE_IN_REGION: [
    'Bu trek sizning hududingizda mavjud emas',
    'Этот трек недоступен в вашем регионе',
    'This track isn’t available in your region',
  ],
  NOT_FOUND: ['Topilmadi', 'Не найдено', 'Not found'],
  NOT_SUBSCRIPTION_OWNER: [
    'Faqat obuna egasi boshqara oladi',
    'Управлять может только владелец подписки',
    'Only the subscription owner can manage this',
  ],
  NO_APPROVED_CREATIVE: [
    'Faollashtirish uchun kamida bitta tasdiqlangan kreativ kerak',
    'Для запуска нужен хотя бы один одобренный креатив',
    'At least one approved creative is required to activate',
  ],
  NO_ARTIST_PROFILE: [
    'San’atkor profili topilmadi',
    'Профиль артиста не найден',
    'Artist profile not found',
  ],
  NO_EMAIL_IDENTITY: [
    'Akkauntda email bilan kirish yo‘q — avval emailni bog‘lang',
    'В аккаунте нет входа по email — сначала привяжите email',
    'Your account has no email sign-in — link an email first',
  ],
  NO_LABEL: ['Leybl topilmadi', 'Лейбл не найден', 'Label not found'],
  NO_PASSWORD: [
    'Akkauntda parol o‘rnatilmagan',
    'Для аккаунта не задан пароль',
    'No password is set for this account',
  ],
  NO_PENDING_DELETION: [
    'Bekor qilinadigan so‘rov yo‘q',
    'Нет запроса для отмены',
    'There is no request to cancel',
  ],
  NO_PHONE: [
    'Akkauntga telefon raqam bog‘lanmagan',
    'К аккаунту не привязан номер телефона',
    'No phone number is linked to your account',
  ],
  NO_SUBSCRIPTION: ['Faol obuna yo‘q', 'Нет активной подписки', 'No active subscription'],
  OFFLINE_DEVICE_LIMIT: [
    'Oflayn qurilmalar soni chegarasiga yetdingiz',
    'Достигнут лимит офлайн-устройств',
    'You’ve reached the offline device limit',
  ],
  OFFLINE_TRACK_LIMIT: [
    'Qurilmadagi oflayn treklar chegarasiga yetdingiz',
    'Достигнут лимит офлайн-треков на устройстве',
    'You’ve reached the offline track limit on this device',
  ],
  OTP_EXPIRED: [
    'Kod muddati tugagan. Yangi kod so‘rang',
    'Срок действия кода истёк. Запросите новый',
    'The code has expired. Request a new one',
  ],
  OTP_INVALID: ['Kod noto‘g‘ri', 'Неверный код', 'Incorrect code'],
  OTP_LOCKED: [
    'Juda ko‘p noto‘g‘ri urinish. Keyinroq qayta urinib ko‘ring',
    'Слишком много неверных попыток. Попробуйте позже',
    'Too many incorrect attempts. Please try again later',
  ],
  ARTIST_HAS_OWNER: [
    'Bu sahifa boshqa hisobga biriktirilgan',
    'Эта страница уже привязана к аккаунту',
    'This page is already linked to an account',
  ],
  ARTIST_NOT_LINKED: [
    'Bu sahifa hech qaysi hisobga biriktirilmagan',
    'Эта страница не привязана к аккаунту',
    'This page is not linked to any account',
  ],
  ARTIST_OWNER_CHANGED: [
    'Sahifaning egasi oʻzgargan. Sahifani yangilab, qayta tekshiring',
    'Владелец страницы изменился. Обновите страницу и проверьте ещё раз',
    'The page owner has changed. Refresh the page and check again',
  ],
  ARTIST_PAYOUT_IN_PROGRESS: [
    'Tugallanmagan pul chiqarish bor. Avval uni toʻlang yoki rad eting, keyin hisobdan uzing',
    'Есть незавершённая выплата. Сначала оплатите или отклоните её, затем отвяжите аккаунт',
    'A payout is still in progress. Pay or reject it first, then unlink the account',
  ],
  FEATURED_NOT_AVAILABLE: [
    'Tanlangan ishtirokchi sanʼatkor topilmadi. Uni olib tashlab, qayta tanlang',
    'Выбранный приглашённый артист не найден. Уберите его и выберите заново',
    'The selected featured artist was not found. Remove them and choose again',
  ],
  FEATURED_IS_PRIMARY: [
    'Asosiy sanʼatkorni ishtirokchi qilib qoʻshib boʻlmaydi',
    'Основного артиста нельзя добавить как участника',
    'The main artist cannot be added as a featured artist',
  ],
  ARTIST_EXISTS: [
    'Bu nomli artist katalogda bor. Uni roʻyxatdan tanlang',
    'Артист с таким именем уже есть в каталоге. Выберите его из списка',
    'An artist with this name is already in the catalogue. Pick them from the list',
  ],
  PLATFORM_SHARE_PAST: [
    'Oʻtgan oy ulushini oʻzgartirib boʻlmaydi',
    'Нельзя изменить долю за прошедший месяц',
    'You can’t change the share for a past month',
  ],
  PLATFORM_SHARE_NOTICE: [
    'Platforma ulushini oshirish uchun kamida 30 kun oldin xabar berish kerak. Keyinroq oyni tanlang',
    'О повышении доли платформы нужно предупредить не менее чем за 30 дней. Выберите более поздний месяц',
    'Raising the platform share needs at least 30 days’ notice. Choose a later month',
  ],
  DUPLICATE_UPLOAD: [
    'Bitta fayl ikki marta tanlangan',
    'Один и тот же файл выбран дважды',
    'The same file was selected twice',
  ],
  PARTNER_REQUIRED: [
    'Bu amal faqat tasdiqlangan hamkorlar uchun',
    'Это действие доступно только подтверждённым партнёрам',
    'This is only available to verified partners',
  ],
  PAYLOAD_TOO_LARGE: [
    'So‘rov hajmi juda katta',
    'Слишком большой объём запроса',
    'The request is too large',
  ],
  PAYMENT_IN_PROGRESS: [
    'Oldingi to‘lov hali yakunlanmagan',
    'Предыдущий платёж ещё не завершён',
    'Your previous payment is still in progress',
  ],
  PAYMENT_METHOD_INVALID: [
    'Karta yaroqsiz. Boshqa karta bilan urinib ko‘ring',
    'Карта недействительна. Попробуйте другую',
    'The card is invalid. Please try another card',
  ],
  PAYMENT_NOT_REFUNDABLE: [
    'Bu to‘lovni qaytarib bo‘lmaydi',
    'Этот платёж нельзя вернуть',
    'This payment can’t be refunded',
  ],
  PAYOUT_ACCOUNT_NOT_PENDING: [
    'Rekvizitlar tekshiruv kutayotgan holatda emas',
    'Реквизиты не ожидают проверки',
    'The payout details are not awaiting review',
  ],
  PAYOUT_ACCOUNT_NOT_VERIFIED: [
    'To‘lov rekvizitlari hali tasdiqlanmagan. Tasdiqlangach so‘rov yuborishingiz mumkin',
    'Реквизиты ещё не подтверждены. Отправить запрос можно после проверки',
    'Your payout details haven’t been verified yet. You can request a payout once they are',
  ],
  PAYOUT_ACCOUNT_REQUIRED: [
    'Avval to‘lov rekvizitlarini kiriting',
    'Сначала укажите платёжные реквизиты',
    'Add your payout details first',
  ],
  PAYOUT_REQUEST_NOT_PENDING: [
    'So‘rov allaqachon ko‘rib chiqilgan',
    'Запрос уже рассмотрен',
    'This payout request has already been reviewed',
  ],
  PAYOUT_REQUEST_NOT_PROCESSING: [
    'To‘lov jarayonda emas — holatni yangilang',
    'Выплата не в обработке — обновите статус',
    'This payout is not in progress — refresh the status',
  ],
  PAYOUT_BELOW_MINIMUM: [
    'Summa minimal chiqarish summasidan kam',
    'Сумма меньше минимальной суммы вывода',
    'The amount is below the minimum payout',
  ],
  PDF_NOT_READY: ['PDF hali tayyor emas', 'PDF ещё не готов', 'The PDF is not ready yet'],
  PERIOD_IN_FUTURE: [
    'Kelajakdagi oy uchun davr ochib bo‘lmaydi',
    'Нельзя открыть период для будущего месяца',
    'You can’t open a period for a future month',
  ],
  PERIOD_LOCKED: [
    'Davr tasdiqlangan yoki yopilgan',
    'Период подтверждён или закрыт',
    'The period is approved or closed',
  ],
  PERIOD_NOT_APPROVED: [
    'Faqat tasdiqlangan davrni yopish mumkin',
    'Закрыть можно только подтверждённый период',
    'Only an approved period can be closed',
  ],
  PHONE_NOT_ALLOWED: [
    'Bu raqamga SMS yuborib bo‘lmaydi',
    'На этот номер нельзя отправить SMS',
    'SMS can’t be sent to this number',
  ],
  PHONE_REQUIRED: [
    'Telefon raqamni kiriting',
    'Укажите номер телефона',
    'Please enter a phone number',
  ],
  PLAN_EXISTS: [
    'Bu kodli tarif mavjud',
    'Тариф с таким кодом уже существует',
    'A plan with this code already exists',
  ],
  PLAN_NOT_FOUND: ['Tarif topilmadi', 'Тариф не найден', 'Plan not found'],
  PLAYLIST_DUPLICATE_TRACKS: [
    'Trek pleylistda allaqachon bor',
    'Трек уже есть в плейлисте',
    'The track is already in the playlist',
  ],
  PLAYLIST_HAS_DUPLICATES: [
    'Pleylistda takroriy treklar bor. Sahifani yangilang',
    'В плейлисте есть повторяющиеся треки. Обновите страницу',
    'The playlist has duplicate tracks. Please refresh',
  ],
  PLAYLIST_LIMIT: [
    'Pleylistlar soni chegarasiga yetdingiz',
    'Достигнут лимит плейлистов',
    'You’ve reached the playlist limit',
  ],
  PLAYLIST_OWN: [
    'O‘z pleylistingizga obuna bo‘lib bo‘lmaydi',
    'Нельзя подписаться на свой плейлист',
    'You can’t follow your own playlist',
  ],
  PLAYLIST_REORDER_MISMATCH: [
    'Pleylist o‘zgargan. Sahifani yangilab, qayta urinib ko‘ring',
    'Плейлист изменился. Обновите страницу и попробуйте снова',
    'The playlist has changed. Please refresh and try again',
  ],
  PLAYLIST_TRACK_LIMIT: [
    'Pleylistdagi treklar soni chegarasidan oshadi',
    'Превышен лимит треков в плейлисте',
    'This would exceed the playlist track limit',
  ],
  PLAY_TIMESTAMP_OUT_OF_RANGE: [
    'Tinglash vaqti noto‘g‘ri. Qurilma soatini tekshiring',
    'Неверное время прослушивания. Проверьте часы устройства',
    'Invalid play time. Please check your device clock',
  ],
  PREMIUM_REQUIRED: [
    'Bu imkoniyat Premium uchun',
    'Эта функция доступна в Premium',
    'This feature requires Premium',
  ],
  PROMO_ALREADY_USED: [
    'Siz bu promo-koddan foydalangansiz',
    'Вы уже использовали этот промокод',
    'You’ve already used this promo code',
  ],
  PROMO_EXHAUSTED: [
    'Promo-kod limiti tugagan',
    'Лимит промокода исчерпан',
    'This promo code has run out',
  ],
  PROMO_EXISTS: [
    'Bu promo-kod mavjud',
    'Такой промокод уже существует',
    'This promo code already exists',
  ],
  PROMO_INVALID: ['Promo-kod yaroqsiz', 'Промокод недействителен', 'The promo code is invalid'],
  PROMO_LIMIT_BELOW_USED: [
    'Limit ishlatilganlar sonidan kam bo‘lishi mumkin emas',
    'Лимит не может быть меньше числа использований',
    'The limit can’t be lower than the number of uses',
  ],
  PROVIDER_ALREADY_LINKED: [
    'Bu turdagi kirish usuli allaqachon bog‘langan',
    'Этот способ входа уже привязан',
    'This sign-in method is already linked',
  ],
  PROVIDER_UNAVAILABLE: [
    'To‘lov tizimi vaqtincha ishlamayapti',
    'Платёжная система временно недоступна',
    'The payment provider is temporarily unavailable',
  ],
  PUBLISHER_NOT_ALLOWED: [
    'Bu nom ostida reliz yuklashga ruxsat yo‘q',
    'Нет прав выпускать релиз от этого имени',
    'You’re not allowed to release under this name',
  ],
  QUALITY_NOT_ALLOWED: [
    'Bu sifat Premium uchun',
    'Это качество доступно в Premium',
    'This quality requires Premium',
  ],
  OQIM_NOT_FOUND: [
    'Oqim sessiyasi tugagan. Qaytadan boshlang',
    'Сессия потока завершилась. Запустите заново',
    'This stream session has ended. Please start again',
  ],
  OQIM_TRACK_NOT_IN_SESSION: [
    'Bu trek joriy oqimda yo‘q',
    'Этого трека нет в текущем потоке',
    'This track isn’t part of the current stream',
  ],
  RADIO_NOT_FOUND: [
    'Radio sessiyasi tugagan. Qaytadan boshlang',
    'Сессия радио завершилась. Запустите заново',
    'The radio session has ended. Please start again',
  ],
  REASON_REQUIRED: ['Sababni ko‘rsating', 'Укажите причину', 'Please give a reason'],
  REFRESH_TOKEN_REUSED: [
    'Xavfsizlik sababli sessiya tugatildi. Qayta kiring',
    'Сессия завершена в целях безопасности. Войдите снова',
    'For your security, the session was ended. Please sign in again',
  ],
  REFUND_AMOUNT_INVALID: [
    'Qaytarish summasi noto‘g‘ri',
    'Неверная сумма возврата',
    'Invalid refund amount',
  ],
  REFUND_UNSUPPORTED: [
    'Bu to‘lov tizimida qaytarish merchant kabineti orqali amalga oshiriladi',
    'Для этой платёжной системы возврат делается в кабинете мерчанта',
    'For this provider, refunds are made in the merchant dashboard',
  ],
  RELEASE_DATE_IN_FUTURE: [
    'Bu reliz allaqachon chiqqan. Sana bugundan keyin bo‘lmasligi kerak',
    'Этот релиз уже вышел. Дата не может быть позже сегодняшней',
    'This release is already out. The date cannot be later than today',
  ],
  RELEASE_DATE_PRESALE: [
    'Oldindan sotuvi bor relizning sanasini o‘zgartirib bo‘lmaydi',
    'Нельзя изменить дату релиза с предпродажей',
    'The date of a release with a presale cannot be changed',
  ],
  RELEASE_DATE_IN_PAST: [
    'Reliz vaqti kelajakda bo‘lishi kerak',
    'Время релиза должно быть в будущем',
    'The release time must be in the future',
  ],
  RELEASE_EMPTY: ['Relizda trek yo‘q', 'В релизе нет треков', 'The release has no tracks'],
  RELEASE_INCOMPLETE: [
    'Reliz to‘liq emas — barcha maydonlarni to‘ldiring',
    'Релиз не заполнен — заполните все поля',
    'The release is incomplete — fill in all fields',
  ],
  RELEASE_NOT_EDITABLE: [
    'Relizni hozir o‘zgartirib bo‘lmaydi',
    'Релиз сейчас нельзя изменить',
    'The release can’t be changed right now',
  ],
  RELEASE_NOT_LIVE: [
    'Tahrir so‘rovi faqat chiqarilgan relizga yuboriladi',
    'Правку можно отправить только для вышедшего релиза',
    'Revisions can only be submitted for live releases',
  ],
  RENEWAL_ALREADY_PAID: [
    'Bu davr allaqachon to‘langan',
    'Этот период уже оплачен',
    'This period has already been paid',
  ],
  RENEWAL_NOT_DUE: [
    'Obunani uzaytirish hali kerak emas',
    'Продлевать подписку ещё рано',
    'Your subscription doesn’t need renewing yet',
  ],
  REPORT_CLOSED: ['Shikoyat yopilgan', 'Жалоба закрыта', 'The report is closed'],
  REQUEST_CLOSED: ['So‘rov yopilgan', 'Запрос закрыт', 'The request is closed'],
  REVERT_STALE: [
    'Ma’lumot o‘zgargan — qaytarib bo‘lmaydi',
    'Данные изменились — отменить нельзя',
    'The data has changed — it can’t be reverted',
  ],
  REVERT_UNSUPPORTED: [
    'Bu turdagi o‘zgarishni qaytarib bo‘lmaydi',
    'Это изменение нельзя отменить',
    'This kind of change can’t be reverted',
  ],
  REVISION_NOT_PENDING: [
    'Tahrir so‘rovi ko‘rib chiqish holatida emas',
    'Правка не на рассмотрении',
    'The revision is not under review',
  ],
  REVOCATION_UNAVAILABLE: [
    'Sessiyani hozir yakunlab bo‘lmadi. Qayta urinib ko‘ring',
    'Не удалось завершить сессию. Попробуйте снова',
    'The session couldn’t be ended right now. Please try again',
  ],
  RINGTONE_NOT_EDITABLE: [
    'Moderatsiyadagi yoki e’lon qilingan ringtonni o‘zgartirib bo‘lmaydi',
    'Рингтон на модерации или опубликованный нельзя изменить',
    'A ringtone under review or published can’t be changed',
  ],
  RINGTONE_NOT_READY: [
    'Rington fayli hali tayyor emas. Birozdan keyin urinib ko‘ring',
    'Файл рингтона ещё не готов. Попробуйте чуть позже',
    'The ringtone file isn’t ready yet. Try again shortly',
  ],
  RINGTONE_NO_AUDIO: [
    'Trekning audiosi hali yuklanmagan',
    'Аудио трека ещё не загружено',
    'The track has no audio yet',
  ],
  RINGTONE_OUT_OF_RANGE: [
    'Bo‘lak trek davomiyligidan oshib ketdi',
    'Фрагмент выходит за пределы трека',
    'The clip goes beyond the track length',
  ],
  RINGTONE_QUOTA_EXCEEDED: [
    'Bepul ringtonlar limiti tugadi. Premium bilan cheksiz yuklab oling',
    'Лимит бесплатных рингтонов исчерпан. С Premium — без ограничений',
    'You’ve used all free ringtone downloads. Get unlimited with Premium',
  ],
  ROLE_BUILTIN: [
    'Tizim rolini o‘zgartirib bo‘lmaydi',
    'Системную роль нельзя изменить',
    'Built-in roles can’t be changed',
  ],
  ROLE_EXISTS: [
    'Bu kodli rol mavjud',
    'Роль с таким кодом уже существует',
    'A role with this code already exists',
  ],
  ROLE_IN_USE: ['Rolda a’zolar bor', 'Роль назначена сотрудникам', 'The role still has members'],
  ROLE_NOT_FOUND: ['Rol topilmadi', 'Роль не найдена', 'Role not found'],
  RUN_IN_PROGRESS: [
    'Bu davr uchun hisob allaqachon bajarilmoqda',
    'Расчёт за этот период уже выполняется',
    'A calculation for this period is already running',
  ],
  RUN_NOT_COMPLETED: [
    'Hisob hali tugamagan',
    'Расчёт ещё не завершён',
    'The calculation hasn’t finished yet',
  ],
  SAME_EMAIL: [
    'Bu sizning joriy emailingiz',
    'Это ваш текущий email',
    'This is already your email',
  ],
  SAME_PLAN: [
    'Siz allaqachon shu tarifdasiz',
    'Вы уже на этом тарифе',
    'You’re already on this plan',
  ],
  SEARCH_BUSY: [
    'Qidiruv vaqtincha band. Birozdan keyin qayta urinib ko‘ring',
    'Поиск временно перегружен. Попробуйте чуть позже',
    'Search is busy. Please try again shortly',
  ],
  SEARCH_UNAVAILABLE: [
    'Qidiruv vaqtincha ishlamayapti',
    'Поиск временно недоступен',
    'Search is temporarily unavailable',
  ],
  SEND_AT_IN_PAST: [
    'Yuborish vaqti o‘tib ketgan',
    'Время отправки уже прошло',
    'The send time is in the past',
  ],
  SEND_AT_TOO_FAR: [
    'Ko‘pi bilan 90 kun oldinga rejalashtirish mumkin',
    'Запланировать можно не более чем на 90 дней вперёд',
    'You can schedule up to 90 days ahead',
  ],
  OVERLOADED: [
    'Server hozir band. Birozdan keyin qayta urinib ko‘ring',
    'Сервер сейчас перегружен. Попробуйте чуть позже',
    'The server is busy right now. Please try again shortly',
  ],
  SERVICE_UNAVAILABLE: [
    'Xizmat vaqtincha mavjud emas. Birozdan keyin qayta urinib ko‘ring',
    'Сервис временно недоступен. Попробуйте чуть позже',
    'The service is temporarily unavailable. Please try again shortly',
  ],
  SESSION_EXPIRED: [
    'Sessiya tugagan. Qaytadan kiring',
    'Сессия истекла. Войдите снова',
    'Your session has expired. Please sign in again',
  ],
  SESSION_REVOKED: [
    'Sessiya yakunlangan. Qaytadan kiring',
    'Сессия завершена. Войдите снова',
    'Your session was ended. Please sign in again',
  ],
  SETTING_DEDICATED_ENDPOINT: [
    'Bu sozlama alohida sahifada o‘zgartiriladi',
    'Эта настройка меняется на отдельной странице',
    'This setting is changed on its own page',
  ],
  SHARE_CODE_EXHAUSTED: [
    'Havola yaratilmadi, qayta urinib ko‘ring',
    'Не удалось создать ссылку, попробуйте снова',
    'The link couldn’t be created, please try again',
  ],
  SIGNATURE_INACTIVE: [
    'Imzo bekor qilingan yoki eskirgan',
    'Подпись отозвана или устарела',
    'The signature is revoked or outdated',
  ],
  SIGN_NOT_STARTED: [
    'Avval SMS kod so‘rang',
    'Сначала запросите SMS-код',
    'Request an SMS code first',
  ],
  SKIP_LIMIT_REACHED: [
    'Soatlik o‘tkazib yuborish limiti tugadi. Premium bilan cheklovsiz',
    'Лимит пропусков на этот час исчерпан. С Premium — без ограничений',
    'You’ve used up your skips for this hour. Go Premium for unlimited skips',
  ],
  SLUG_TAKEN: ['Bu manzil band', 'Этот адрес уже занят', 'This address is already taken'],
  SMS_BUDGET_EXCEEDED: [
    'SMS xizmati vaqtincha mavjud emas. Keyinroq urinib ko‘ring',
    'SMS временно недоступны. Попробуйте позже',
    'SMS is temporarily unavailable. Please try again later',
  ],
  SMS_INVALID_PHONE: [
    'Bu raqamga SMS yuborib bo‘lmaydi',
    'На этот номер нельзя отправить SMS',
    'SMS can’t be sent to this number',
  ],
  SMS_MESSAGE_NOT_FOUND: ['Xabar topilmadi', 'Сообщение не найдено', 'Message not found'],
  SMS_SEND_FAILED: [
    'SMS yuborib bo‘lmadi. Keyinroq urinib ko‘ring',
    'Не удалось отправить SMS. Попробуйте позже',
    'The SMS couldn’t be sent. Please try again later',
  ],
  SMS_UNAVAILABLE: [
    'SMS xizmati vaqtincha ishlamayapti',
    'SMS-сервис временно недоступен',
    'The SMS service is temporarily unavailable',
  ],
  SPLIT_DUPLICATE_HOLDER: [
    'Bitta huquq egasi ikki marta ko‘rsatilgan',
    'Правообладатель указан дважды',
    'A rights holder is listed twice',
  ],
  SPLIT_HOLDER_NOT_FOUND: [
    'Huquq egasi topilmadi',
    'Правообладатель не найден',
    'Rights holder not found',
  ],
  SPLIT_OWNER_REQUIRED: [
    'Daromad bo‘linishini faqat huquq egasi (leybl yoki san’atkor profili egasi) o‘zgartira oladi',
    'Изменить распределение доходов может только владелец правообладателя (лейбла или профиля артиста)',
    'Only the rights holder’s owner (label or artist profile owner) can change revenue splits',
  ],
  STATEMENT_REQUIRED: [
    'E’tiroz matnini yozing (kamida 10 belgi)',
    'Напишите текст возражения (не менее 10 символов)',
    'Write your statement (at least 10 characters)',
  ],
  STEP_UP_REQUIRED: [
    'Bu amal uchun qayta tasdiqlash kerak',
    'Для этого действия нужно повторное подтверждение',
    'Please confirm it’s you to continue',
  ],
  STEP_UP_REQUIRES_TOTP: [
    'Tasdiqlash uchun 2FA kodi kerak',
    'Для подтверждения нужен код 2FA',
    'A 2FA code is required to confirm',
  ],
  STEP_UP_UNAVAILABLE: [
    'Qayta tasdiqlash vaqtincha ishlamayapti. Birozdan so‘ng urinib ko‘ring',
    'Повторное подтверждение временно недоступно. Попробуйте позже',
    'Confirmation is temporarily unavailable. Please try again later',
  ],
  STUDENT_VERIFICATION_REQUIRED: [
    'Talaba tarifi uchun talabalikni tasdiqlang',
    'Для студенческого тарифа подтвердите статус студента',
    'Verify your student status for the Student plan',
  ],
  SUPER_ADMIN_REQUIRED: [
    'Bu amalni faqat super admin tasdiqlaydi',
    'Это действие подтверждает только суперадмин',
    'Only a super admin can approve this',
  ],
  TAKEDOWN_ALREADY_OPEN: [
    'Bu kontent bo‘yicha olib tashlash so‘rovi allaqachon ochiq',
    'По этому контенту уже открыт запрос на удаление',
    'A takedown request is already open for this content',
  ],
  TAKEDOWN_ALREADY_REQUESTED: [
    'Olib tashlash allaqachon so‘ralgan',
    'Удаление уже запрошено',
    'A takedown has already been requested',
  ],
  TAKEDOWN_RESTORE_REQUIRES_APPROVAL: [
    'Mualliflik huquqi bo‘yicha olib tashlangan kontent faqat takedown jarayoni orqali tiklanadi',
    'Контент, удалённый по авторским правам, восстанавливается только через процедуру takedown',
    'Content removed for copyright can only be restored through the takedown process',
  ],
  TARGET_NOT_FOUND: [
    'Bog‘langan kontent topilmadi',
    'Связанный контент не найден',
    'Linked content not found',
  ],
  TELEGRAM_AUTH_EXPIRED: [
    'Telegram ma’lumoti eskirgan. Qayta urinib ko‘ring',
    'Данные Telegram устарели. Попробуйте снова',
    'Telegram data has expired. Please try again',
  ],
  TELEGRAM_AUTH_REPLAYED: [
    'Telegram ma’lumoti allaqachon ishlatilgan. Qayta urinib ko‘ring',
    'Данные Telegram уже использованы. Попробуйте снова',
    'Telegram data was already used. Please try again',
  ],
  TELEGRAM_NOT_CONFIGURED: [
    'Telegram orqali kirish hozircha mavjud emas',
    'Вход через Telegram пока недоступен',
    'Telegram sign-in is not available yet',
  ],
  TELEGRAM_UNAVAILABLE: [
    'Telegram orqali kirish vaqtincha ishlamayapti',
    'Вход через Telegram временно недоступен',
    'Telegram sign-in is temporarily unavailable',
  ],
  TEXT_HASH_MISMATCH: [
    'Imzolangan matn versiyaga mos emas',
    'Подписанный текст не совпадает с версией',
    'The signed text doesn’t match the version',
  ],
  TICKET_CLOSED: ['Murojaat yopilgan', 'Обращение закрыто', 'The ticket is closed'],
  TOO_MANY_REQUESTS: [
    'Juda ko‘p urinish. Birozdan keyin qayta urinib ko‘ring',
    'Слишком много попыток. Попробуйте чуть позже',
    'Too many attempts. Please try again shortly',
  ],
  TRACKS_NOT_READY: [
    'Audio hali qayta ishlanmoqda',
    'Аудио ещё обрабатывается',
    'The audio is still being processed',
  ],
  TRACK_IN_RELEASE: [
    'Trek relizga kiritilgan — relizni yuboring',
    'Трек входит в релиз — отправьте релиз',
    'The track is part of a release — submit the release',
  ],
  TRACK_NOT_AVAILABLE: [
    'Ba’zi treklar mavjud emas',
    'Некоторые треки недоступны',
    'Some tracks are unavailable',
  ],
  TRACK_NOT_EDITABLE: [
    'Trekni hozir yuborib bo‘lmaydi',
    'Трек сейчас нельзя отправить',
    'The track can’t be submitted right now',
  ],
  TRACK_NOT_FOUND: ['Trek topilmadi', 'Трек не найден', 'Track not found'],
  TRACK_NOT_IN_RELEASE: [
    'Trek bu relizda emas',
    'Трека нет в этом релизе',
    'The track isn’t in this release',
  ],
  TRACK_NOT_LIVE: [
    'Tahrir so‘rovi faqat chiqarilgan trekka yuboriladi',
    'Правку можно отправить только для вышедшего трека',
    'Revisions can only be submitted for live tracks',
  ],
  TRACK_ORDER_MISMATCH: [
    'Treklar tartibi o‘zgargan. Sahifani yangilang',
    'Порядок треков изменился. Обновите страницу',
    'The track order has changed. Please refresh',
  ],
  UNAUTHORIZED: [
    'Davom etish uchun tizimga kiring',
    'Войдите, чтобы продолжить',
    'Please sign in to continue',
  ],
  UNKNOWN_ADMIN_ROLE: [
    'Noma’lum admin roli',
    'Неизвестная роль администратора',
    'Unknown admin role',
  ],
  UNKNOWN_SECTION: ['Noma’lum bo‘lim', 'Неизвестный раздел', 'Unknown section'],
  UNPROCESSABLE_ENTITY: ['Ma’lumotlar noto‘g‘ri', 'Некорректные данные', 'The data is invalid'],
  UNSUPPORTED_CONTENT_TYPE: [
    'Fayl turi qo‘llab-quvvatlanmaydi',
    'Тип файла не поддерживается',
    'This file type isn’t supported',
  ],
  UNSUPPORTED_MEDIA_TYPE: [
    'Fayl turi qo‘llab-quvvatlanmaydi',
    'Тип файла не поддерживается',
    'This file type isn’t supported',
  ],
  UNSUPPORTED_TARGET: [
    'Bu yerda faqat izohlarni olib tashlash mumkin',
    'Здесь можно удалять только комментарии',
    'Only comments can be removed here',
  ],
  UPC_CONFLICT: [
    'Bu UPC boshqa relizda ishlatilgan',
    'Этот UPC уже используется в другом релизе',
    'This UPC is already used by another release',
  ],
  UPLOAD_EXPIRED: [
    'Yuklash muddati tugagan. Qaytadan yuklang',
    'Срок загрузки истёк. Загрузите заново',
    'The upload has expired. Please upload again',
  ],
  UPLOAD_IN_USE: [
    'Fayl allaqachon ishlatilmoqda',
    'Файл уже используется',
    'The file is already in use',
  ],
  UPLOAD_NOT_COMPLETE: [
    'Fayl yuklanishi yakunlanmagan',
    'Загрузка файла не завершена',
    'The file upload isn’t complete',
  ],
  UPLOAD_NOT_FOUND: [
    'Yuklangan fayl topilmadi — qayta yuklang',
    'Загруженный файл не найден — загрузите снова',
    'Uploaded file not found — please upload again',
  ],
  UPLOAD_PARTS_INVALID: [
    'Fayl to‘liq yuklanmadi — qayta yuklang',
    'Файл загружен не полностью — загрузите снова',
    'The file wasn’t fully uploaded — please upload again',
  ],
  UPLOAD_SIZE_MISMATCH: [
    'Fayl hajmi mos emas — qayta yuklang',
    'Размер файла не совпадает — загрузите снова',
    'The file size doesn’t match — please upload again',
  ],
  UPLOAD_USAGE_NOT_ALLOWED: [
    'Bu turdagi faylni bu yerga yuklab bo‘lmaydi',
    'Этот тип файла здесь загрузить нельзя',
    'This type of file can’t be uploaded here',
  ],
  USER_ALREADY_DELETED: [
    'Foydalanuvchi allaqachon o‘chirilgan',
    'Пользователь уже удалён',
    'The user has already been deleted',
  ],
  USER_NOT_FOUND: ['Foydalanuvchi topilmadi', 'Пользователь не найден', 'User not found'],
  VALIDATION_ERROR: [
    'Ma’lumotlar noto‘g‘ri. Maydonlarni tekshiring',
    'Некорректные данные. Проверьте поля',
    'Some fields are invalid. Please check them',
  ],
  VALIDATION_FAILED: [
    'Ma’lumotlar noto‘g‘ri. Maydonlarni tekshiring',
    'Некорректные данные. Проверьте поля',
    'Some fields are invalid. Please check them',
  ],
  VERSION_IMMUTABLE: [
    'Chop etilgan versiyani o‘zgartirib bo‘lmaydi',
    'Опубликованную версию нельзя изменить',
    'A published version can’t be changed',
  ],
  VIDEO_FILE_NOT_REPLACEABLE: [
    'YouTube videosining faylini almashtirib bo‘lmaydi',
    'Файл видео с YouTube заменить нельзя',
    'The file of a YouTube video can’t be replaced',
  ],
  VIDEO_REPLACEMENT_PENDING: [
    'Bu klipning yangi fayli hali tayyorlanmoqda yoki tekshirilmoqda. Tugashini kuting',
    'Новый файл этого клипа ещё обрабатывается или проверяется. Дождитесь окончания',
    'This video’s new file is still being processed or reviewed. Please wait for it to finish',
  ],
  VIDEO_NOT_EDITABLE: [
    'Moderatsiyadagi yoki e’lon qilingan videoni o‘zgartirib bo‘lmaydi',
    'Видео на модерации или опубликованное нельзя изменить',
    'A video under review or published can’t be changed',
  ],
  VIDEO_NOT_READY: [
    'Video hali tayyorlanmoqda. Birozdan keyin qayta oching',
    'Видео ещё обрабатывается. Откройте чуть позже',
    'The video is still processing. Please try again shortly',
  ],
  VIDEO_PROCESSING_FAILED: [
    'Video faylini qayta ishlab bo‘lmadi. Boshqa fayl yuklang',
    'Не удалось обработать видеофайл. Загрузите другой файл',
    'The video file couldn’t be processed. Please upload another file',
  ],
  VIEW_AS_EXPIRED: [
    'Ko‘rish sessiyasi tugagan',
    'Сессия просмотра завершена',
    'The view-as session has ended',
  ],
  VIEW_AS_SELF: [
    'O‘zingizni bu rejimda ko‘rish shart emas',
    'Просматривать себя в этом режиме не нужно',
    'You don’t need to view yourself in this mode',
  ],
  WEBHOOK_IP_FORBIDDEN: ['Ruxsat yo‘q', 'Доступ запрещён', 'Access denied'],
  WEBHOOK_NOT_CONFIGURED: [
    'Webhook sozlanmagan',
    'Webhook не настроен',
    'Webhook is not configured',
  ],
  WEBHOOK_TIMESTAMP_INVALID: [
    'So‘rov vaqti eskirgan',
    'Время запроса устарело',
    'The request timestamp is too old',
  ],
} as const satisfies Record<string, readonly [string, string, string]>;

export type ApiErrorCode = keyof typeof T;

/** API qaytaradigan barcha ma'lum xato kodlari (alifbo tartibida). */
export const API_ERROR_CODES = Object.keys(T).sort() as ApiErrorCode[];

const pick = (i: 0 | 1 | 2) =>
  Object.fromEntries(Object.entries(T).map(([k, v]) => [k, v[i]])) as Record<ApiErrorCode, string>;

/** uz-Latn — kirill generatsiyasi uchun asos. */
export const apiErrorMessagesUzLatn: Record<ApiErrorCode, string> = pick(0);

/** Kod → matn, 4 tilda. Klientlar o'z i18n lug'atining `apiErrors` maydoniga qo'shadi. */
export const API_ERROR_MESSAGES: Record<
  'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en',
  Record<ApiErrorCode, string>
> = {
  'uz-Latn': apiErrorMessagesUzLatn,
  'uz-Cyrl': apiErrorMessagesUzCyrl as Record<ApiErrorCode, string>,
  ru: pick(1),
  en: pick(2),
};

/** Noma'lum kod uchun umumiy matn. */
export const API_ERROR_FALLBACK: Record<'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en', string> = {
  'uz-Latn': 'Nimadir xato ketdi. Qayta urinib koʻring',
  'uz-Cyrl': 'Нимадир хато кетди. Қайта уриниб кўринг',
  ru: 'Что-то пошло не так. Попробуйте ещё раз',
  en: 'Something went wrong. Please try again',
};

export const isKnownApiErrorCode = (code: unknown): code is ApiErrorCode =>
  typeof code === 'string' && Object.prototype.hasOwnProperty.call(T, code);

/** Kod → foydalanuvchi matni (noma'lum kod — umumiy matn). */
export function apiErrorMessage(code: string | null | undefined, locale: string): string {
  const l = (locale in API_ERROR_MESSAGES ? locale : 'uz-Latn') as keyof typeof API_ERROR_MESSAGES;
  return code && isKnownApiErrorCode(code) ? API_ERROR_MESSAGES[l][code] : API_ERROR_FALLBACK[l];
}
