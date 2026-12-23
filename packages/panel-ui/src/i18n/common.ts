/** Ikkala panel uchun umumiy matnlar (tugmalar, jadval, kirish, yuklash, holatlar). */
import type { DeepStrings } from './core';

export const commonUz = {
  common: {
    save: 'Saqlash', saving: 'Saqlanmoqda…', saved: 'Saqlandi', savedAt: 'Saqlandi · {time}', cancel: 'Bekor qilish', confirm: 'Tasdiqlash',
    delete: "O'chirish", edit: 'Tahrirlash', close: 'Yopish', back: 'Orqaga', next: 'Keyingi', continue: 'Davom etish', submit: 'Yuborish',
    search: 'Qidirish', searchPlaceholder: 'Qidirish…', filter: 'Filtr', filters: 'Filtrlar', clearFilters: 'Filtrlarni tozalash', export: 'Eksport',
    exportCsv: 'CSV eksport', import: 'Import', retry: 'Qayta urinish', undo: 'Qaytarish', loading: 'Yuklanmoqda…', actions: 'Amallar', all: 'Hammasi',
    yes: 'Ha', no: "Yo'q", none: "Yo'q", optional: 'ixtiyoriy', required: 'majburiy', details: 'Batafsil', view: "Ko'rish", add: "Qo'shish",
    create: 'Yaratish', remove: 'Olib tashlash', apply: "Qo'llash", reset: 'Tiklash', copy: 'Nusxalash', copied: 'Nusxalandi', download: 'Yuklab olish',
    upload: 'Yuklash', logout: 'Chiqish', settings: 'Sozlamalar', language: 'Til', more: "Ko'proq", select: 'Tanlang', selected: '{count} ta tanlandi',
    selectAll: 'Hammasini tanlash', selectRow: 'Qatorni tanlash', clearSelection: 'Tanlovni bekor qilish', range: '{from}–{to} / {total}', prevPage: 'Oldingi sahifa',
    nextPage: 'Keyingi sahifa', rowsPerPage: 'Sahifada', noResults: 'Hech narsa topilmadi', noResultsHint: "Qidiruv so'zini yoki filtrlarni o'zgartirib ko'ring.",
    error: 'Nimadir xato ketdi', errorHint: "Ma'lumotni yuklab bo'lmadi. Internet aloqasini tekshirib, qayta urinib ko'ring.", savedFilters: 'Saqlangan filtrlar',
    saveFilter: 'Joriy filtrni saqlash', filterName: 'Filtr nomi', noSavedFilters: "Hali saqlangan filtr yo'q", sortAsc: "O'sish tartibida", sortDesc: 'Kamayish tartibida',
    sortBy: '{column} bo\'yicha saralash', today: 'Bugun', last7: '7 kun', last28: '28 kun', last90: '90 kun', last365: '1 yil', day: 'Kun', week: 'Hafta', month: 'Oy',
    collapseSidebar: "Menyuni yig'ish", expandSidebar: 'Menyuni ochish', openMenu: 'Menyuni ochish', closeMenu: 'Menyuni yopish', commandPlaceholder: "Bo'lim yoki amalni qidiring…",
    commandEmpty: 'Mos natija yo\'q', commandHint: 'Tezkor qidiruv', skipToContent: "Asosiy kontentga o'tish", mockBanner: "Namuna ma'lumotlar rejimi — API ulanmagan",
    changedFrom: 'oldingi davrga nisbatan', vsPrevious: 'oldingi davrga nisbatan', perPage: '{count} ta', page: 'Sahifa {page} / {total}', notAvailable: 'Mavjud emas',
    showTable: "Jadval ko'rinishi", showChart: "Grafik ko'rinishi", account: 'Hisob', profile: 'Profil', help: 'Yordam', comingSoon: 'Tez orada', keyboardShortcuts: 'Klaviatura yorliqlari',
    dismiss: 'Yopish', deleted: "O'chirildi", updated: 'Yangilandi', created: 'Yaratildi', unsavedChanges: "Saqlanmagan o'zgarishlar bor", discard: 'Bekor qilish', mainNav: 'Asosiy menyu', progress: 'Bosqichlar',
  },
  validation: {
    required: "Bu maydonni to'ldiring", phone: "Telefon raqam +998 XX XXX XX XX ko'rinishida bo'lsin", code6: "Kod 6 ta raqamdan iborat bo'lsin", email: "Email manzil noto'g'ri",
    min: 'Kamida {min} ta belgi kiriting', max: "Ko'pi bilan {max} ta belgi", url: "Havola https:// bilan boshlansin", number: 'Raqam kiriting', invalid: "Qiymat noto'g'ri",
  },
  /** `@zornavo/shared` validatsiya xato kodlari (masalan BANK_DETAILS_ERROR_CODES) — kod = kalit. */
  validationCodes: {
    HOLDER_NAME_INVALID: "Ism-familiya 3 dan 120 tagacha belgi bo'lsin", BANK_NAME_INVALID: "Bank nomi 2 dan 120 tagacha belgi bo'lsin",
    ACCOUNT_NUMBER_INVALID: "Hisob raqami 20 xonali yoki karta raqami 16 xonali bo'lishi kerak", MFO_INVALID: "MFO 5 xonali bo'lishi kerak",
    INN_INVALID: "STIR (INN) 9 xonali bo'lishi kerak",
  },
  auth: {
    title: 'Kirish', phone: 'Telefon raqam', phoneHint: 'SMS orqali tasdiqlash kodi yuboramiz', getCode: 'Kod olish', code: 'Tasdiqlash kodi', codeSentTo: '{phone} raqamiga 6 xonali kod yubordik',
    resend: 'Kodni qayta yuborish', resendIn: 'Qayta yuborish: {sec} s', verify: 'Kirish', email: 'Email', password: 'Parol', signIn: 'Kirish', byPhone: 'Telefon orqali', byEmail: 'Email orqali',
    changePhone: "Raqamni o'zgartirish", mockHint: 'Namuna rejim: istalgan raqam, kod — {code}', invalidCode: "Kod noto'g'ri yoki muddati o'tgan", invalidCredentials: "Email yoki parol noto'g'ri",
    turnstile: "Siz robot emasligingizni tasdiqlang", turnstileFailed: "Tekshiruv o'tmadi, sahifani yangilang", sessionExpired: 'Sessiya tugadi, qaytadan kiring', signedOut: 'Tizimdan chiqdingiz',
    mfaTitle: 'Ikki bosqichli tasdiqlash', mfaBody: "Autentifikator ilovasidagi 6 xonali kodni yoki zaxira kodlardan birini kiriting.", mfaCode: 'Ilovadagi kod yoki zaxira kod', mfaVerify: 'Tasdiqlash', mfaInvalid: "Kod noto'g'ri. Ilovadagi yangi kodni kiriting",
    persona: 'Namuna foydalanuvchi', secureNote: "Ulanish himoyalangan. Kodni hech kimga aytmang.",
  },
  upload: {
    drop: 'Faylni shu yerga tashlang yoki', browse: 'kompyuterdan tanlang', uploading: 'Yuklanmoqda… {percent}%', done: 'Yuklandi', failed: 'Yuklab bo\'lmadi', retry: 'Qayta yuklash',
    cancel: "Yuklashni to'xtatish", invalidType: 'Bu fayl turi qabul qilinmaydi. Ruxsat: {types}', tooLarge: 'Fayl juda katta. Eng ko\'pi: {max}', allowed: 'Formatlar: {types} · {max} gacha',
    replace: 'Almashtirish', checking: 'Tekshirilmoqda…',
  },
  status: {
    calculated: 'Hisoblangan', declined: 'Rad etildi', draft: 'Qoralama', processing: 'Qayta ishlanmoqda', in_review: 'Moderatsiyada', rejected: 'Rad etilgan', scheduled: 'Rejalashtirilgan', published: 'Chiqarilgan', taken_down: 'Olib tashlangan',
    pending: 'Kutilmoqda', approved: 'Tasdiqlangan', active: 'Faol', inactive: 'Nofaol', invited: 'Taklif qilingan', blocked: 'Bloklangan', signed: 'Imzolangan', open: 'Ochiq', paid: "To'langan",
    failed: 'Xato', succeeded: 'Muvaffaqiyatli', refunded: 'Qaytarilgan', paused: "To'xtatilgan", ended: 'Tugagan', resolved: 'Hal qilingan', closed: 'Yopilgan', expired: "Muddati o'tgan",
  },
  /** 2FA zaxira kodlari (W35): bir marta ko'rsatish, nusxa/yuklab olish, qayta yaratish, kirishda ishlatish. */
  mfaRecovery: {
    title: 'Zaxira kodlar', body: "Telefoningiz yo'qolsa, autentifikator kodi o'rniga shu kodlardan birini kiriting. Har bir kod faqat bir marta ishlaydi.",
    showOnceTitle: 'Zaxira kodlaringizni saqlang', showOnceBody: "Kodlar faqat hozir ko'rsatiladi. Ularni xavfsiz joyda saqlang — parol menejeri yoki chop etilgan nusxa.",
    copyAll: 'Hammasini nusxalash', copied: 'Kodlar nusxalandi', download: 'Yuklab olish (.txt)', fileHeader: 'ZoʻrNavo {product} — 2FA zaxira kodlari',
    savedConfirm: 'Kodlarni xavfsiz joyda saqladim', done: 'Tayyor', remaining: '{count} / {total} ta kod qoldi', none: "Zaxira kodlar hali yaratilmagan",
    low: "Zaxira kodlar kam qoldi ({count} ta). Yangilarini yarating.", empty: "Zaxira kodlar tugagan. Telefon yo'qolsa, hisobga kira olmaysiz — yangi kodlar yarating.",
    generatedAt: 'Yaratilgan: {date}', regenerate: 'Yangi kodlar yaratish', generate: 'Kodlar yaratish', regenerated: 'Yangi zaxira kodlar yaratildi',
    regenerateHint: "Yangi to'plam yaratilganda eski kodlar darhol bekor bo'ladi.", useRecovery: "Zaxira kod ishlatish", useTotp: 'Autentifikator kodini kiritish',
    recoveryLabel: 'Zaxira kod', recoveryHint: "Saqlab qo'ygan zaxira kodlaringizdan birini kiriting (masalan, {example}).", invalidFormat: "Zaxira kod 8 ta harf/raqamdan iborat bo'ladi",
    mfaOff: "2FA yoqilmagan — zaxira kodlar 2FA yoqilganda beriladi",
  },
  stepUp: {
    title: 'Shaxsingizni tasdiqlang', description: "Bu muhim amal. Davom etish uchun autentifikator ilovasidagi 6 xonali kodni kiriting.", descriptionSms: "Davom etish uchun telefoningizga yuborilgan SMS kodni kiriting.",
    code: 'Tasdiqlash kodi', confirm: 'Tasdiqlash va davom etish', failed: "Kod noto'g'ri, qayta urinib ko'ring", mockHint: 'Namuna rejim: istalgan 6 xonali kod',
  },
  notFound: { title: 'Sahifa topilmadi', body: "Havola eskirgan yoki sahifa ko'chirilgan bo'lishi mumkin.", home: 'Bosh sahifaga' },
  idle: {
    title: 'Sessiya tez orada tugaydi', body: "Siz bir muddat faol bo'lmadingiz. Xavfsizlik uchun {sec} soniyadan keyin tizimdan chiqasiz.", stay: 'Davom etish', logout: 'Hozir chiqish',
  },
};

export type CommonMessages = typeof commonUz;

export const commonRu: DeepStrings<CommonMessages> = {
  common: {
    save: 'Сохранить', saving: 'Сохранение…', saved: 'Сохранено', savedAt: 'Сохранено · {time}', cancel: 'Отмена', confirm: 'Подтвердить', delete: 'Удалить', edit: 'Изменить',
    close: 'Закрыть', back: 'Назад', next: 'Далее', continue: 'Продолжить', submit: 'Отправить', search: 'Поиск', searchPlaceholder: 'Поиск…', filter: 'Фильтр', filters: 'Фильтры',
    clearFilters: 'Сбросить фильтры', export: 'Экспорт', exportCsv: 'Экспорт CSV', import: 'Импорт', retry: 'Повторить', undo: 'Отменить', loading: 'Загрузка…', actions: 'Действия',
    all: 'Все', yes: 'Да', no: 'Нет', none: 'Нет', optional: 'необязательно', required: 'обязательно', details: 'Подробнее', view: 'Открыть', add: 'Добавить', create: 'Создать',
    remove: 'Убрать', apply: 'Применить', reset: 'Сбросить', copy: 'Копировать', copied: 'Скопировано', download: 'Скачать', upload: 'Загрузить', logout: 'Выйти', settings: 'Настройки',
    language: 'Язык', more: 'Ещё', select: 'Выберите', selected: 'Выбрано: {count}', selectAll: 'Выбрать все', selectRow: 'Выбрать строку', clearSelection: 'Снять выделение',
    range: '{from}–{to} из {total}', prevPage: 'Предыдущая страница', nextPage: 'Следующая страница', rowsPerPage: 'На странице', noResults: 'Ничего не найдено',
    noResultsHint: 'Попробуйте изменить запрос или фильтры.', error: 'Что-то пошло не так', errorHint: 'Не удалось загрузить данные. Проверьте подключение и попробуйте снова.',
    savedFilters: 'Сохранённые фильтры', saveFilter: 'Сохранить текущий фильтр', filterName: 'Название фильтра', noSavedFilters: 'Сохранённых фильтров пока нет',
    sortAsc: 'По возрастанию', sortDesc: 'По убыванию', sortBy: 'Сортировать по «{column}»', today: 'Сегодня', last7: '7 дней', last28: '28 дней', last90: '90 дней', last365: '1 год',
    day: 'День', week: 'Неделя', month: 'Месяц', collapseSidebar: 'Свернуть меню', expandSidebar: 'Развернуть меню', openMenu: 'Открыть меню', closeMenu: 'Закрыть меню',
    commandPlaceholder: 'Найдите раздел или действие…', commandEmpty: 'Ничего не найдено', commandHint: 'Быстрый поиск', skipToContent: 'Перейти к содержимому',
    mockBanner: 'Режим демо-данных — API не подключён', changedFrom: 'к предыдущему периоду', vsPrevious: 'к предыдущему периоду', perPage: '{count}', page: 'Страница {page} из {total}',
    notAvailable: 'Недоступно', showTable: 'Таблица', showChart: 'График', account: 'Аккаунт', profile: 'Профиль', help: 'Помощь', comingSoon: 'Скоро', keyboardShortcuts: 'Горячие клавиши',
    dismiss: 'Закрыть', deleted: 'Удалено', updated: 'Обновлено', created: 'Создано', unsavedChanges: 'Есть несохранённые изменения', discard: 'Отменить', mainNav: 'Основное меню', progress: 'Этапы',
  },
  validation: {
    required: 'Заполните это поле', phone: 'Номер в формате +998 XX XXX XX XX', code6: 'Код состоит из 6 цифр', email: 'Неверный email', min: 'Минимум {min} символов',
    max: 'Максимум {max} символов', url: 'Ссылка должна начинаться с https://', number: 'Введите число', invalid: 'Неверное значение',
  },
  validationCodes: {
    HOLDER_NAME_INVALID: 'Имя и фамилия — от 3 до 120 символов', BANK_NAME_INVALID: 'Название банка — от 2 до 120 символов',
    ACCOUNT_NUMBER_INVALID: 'Расчётный счёт — 20 цифр или номер карты — 16 цифр', MFO_INVALID: 'МФО состоит из 5 цифр',
    INN_INVALID: 'ИНН (СТИР) состоит из 9 цифр',
  },
  auth: {
    title: 'Вход', phone: 'Номер телефона', phoneHint: 'Отправим код подтверждения по SMS', getCode: 'Получить код', code: 'Код подтверждения', codeSentTo: 'Мы отправили 6-значный код на {phone}',
    resend: 'Отправить код повторно', resendIn: 'Повторно через {sec} с', verify: 'Войти', email: 'Email', password: 'Пароль', signIn: 'Войти', byPhone: 'По телефону', byEmail: 'По email',
    changePhone: 'Изменить номер', mockHint: 'Демо-режим: любой номер, код — {code}', invalidCode: 'Неверный или просроченный код', invalidCredentials: 'Неверный email или пароль',
    turnstile: 'Подтвердите, что вы не робот', turnstileFailed: 'Проверка не пройдена, обновите страницу', sessionExpired: 'Сессия истекла, войдите снова', signedOut: 'Вы вышли из системы',
    mfaTitle: 'Двухэтапная проверка', mfaBody: 'Введите 6-значный код из приложения-аутентификатора или один из резервных кодов.', mfaCode: 'Код из приложения или резервный код', mfaVerify: 'Подтвердить', mfaInvalid: 'Неверный код. Введите новый код из приложения',
    persona: 'Демо-пользователь', secureNote: 'Соединение защищено. Никому не сообщайте код.',
  },
  upload: {
    drop: 'Перетащите файл сюда или', browse: 'выберите на компьютере', uploading: 'Загрузка… {percent}%', done: 'Загружено', failed: 'Не удалось загрузить', retry: 'Загрузить снова',
    cancel: 'Остановить загрузку', invalidType: 'Этот тип файла не принимается. Допустимо: {types}', tooLarge: 'Файл слишком большой. Максимум: {max}', allowed: 'Форматы: {types} · до {max}',
    replace: 'Заменить', checking: 'Проверка…',
  },
  status: {
    calculated: 'Рассчитан', declined: 'Отклонено', draft: 'Черновик', processing: 'Обработка', in_review: 'На модерации', rejected: 'Отклонён', scheduled: 'Запланирован', published: 'Опубликован', taken_down: 'Снят',
    pending: 'Ожидает', approved: 'Одобрен', active: 'Активен', inactive: 'Неактивен', invited: 'Приглашён', blocked: 'Заблокирован', signed: 'Подписан', open: 'Открыт', paid: 'Оплачен',
    failed: 'Ошибка', succeeded: 'Успешно', refunded: 'Возвращён', paused: 'Приостановлен', ended: 'Завершён', resolved: 'Решён', closed: 'Закрыт', expired: 'Истёк',
  },
  mfaRecovery: {
    title: 'Резервные коды', body: 'Если потеряете телефон, введите один из этих кодов вместо кода из приложения. Каждый код работает только один раз.',
    showOnceTitle: 'Сохраните резервные коды', showOnceBody: 'Коды показываются только сейчас. Сохраните их в надёжном месте — в менеджере паролей или на бумаге.',
    copyAll: 'Скопировать все', copied: 'Коды скопированы', download: 'Скачать (.txt)', fileHeader: 'ZoʻrNavo {product} — резервные коды 2FA',
    savedConfirm: 'Я сохранил(а) коды в надёжном месте', done: 'Готово', remaining: 'Осталось кодов: {count} из {total}', none: 'Резервные коды ещё не созданы',
    low: 'Осталось мало резервных кодов ({count}). Создайте новые.', empty: 'Резервные коды закончились. Если потеряете телефон, не сможете войти — создайте новые коды.',
    generatedAt: 'Созданы: {date}', regenerate: 'Создать новые коды', generate: 'Создать коды', regenerated: 'Новые резервные коды созданы',
    regenerateHint: 'После создания нового набора старые коды сразу перестают работать.', useRecovery: 'Использовать резервный код', useTotp: 'Ввести код из приложения',
    recoveryLabel: 'Резервный код', recoveryHint: 'Введите один из сохранённых резервных кодов (например, {example}).', invalidFormat: 'Резервный код состоит из 8 букв/цифр',
    mfaOff: '2FA не включена — резервные коды выдаются при включении 2FA',
  },
  stepUp: {
    title: 'Подтвердите личность', description: 'Это важное действие. Для продолжения введите 6-значный код из приложения-аутентификатора.', descriptionSms: 'Для продолжения введите код из SMS.',
    code: 'Код подтверждения', confirm: 'Подтвердить и продолжить', failed: 'Неверный код, попробуйте снова', mockHint: 'Демо-режим: любой 6-значный код',
  },
  notFound: { title: 'Страница не найдена', body: 'Ссылка могла устареть, или страница была перемещена.', home: 'На главную' },
  idle: { title: 'Сессия скоро завершится', body: 'Вы были неактивны. В целях безопасности выход произойдёт через {sec} с.', stay: 'Продолжить', logout: 'Выйти сейчас' },
};

export const commonEn: DeepStrings<CommonMessages> = {
  common: {
    save: 'Save', saving: 'Saving…', saved: 'Saved', savedAt: 'Saved · {time}', cancel: 'Cancel', confirm: 'Confirm', delete: 'Delete', edit: 'Edit', close: 'Close', back: 'Back',
    next: 'Next', continue: 'Continue', submit: 'Submit', search: 'Search', searchPlaceholder: 'Search…', filter: 'Filter', filters: 'Filters', clearFilters: 'Clear filters',
    export: 'Export', exportCsv: 'Export CSV', import: 'Import', retry: 'Try again', undo: 'Undo', loading: 'Loading…', actions: 'Actions', all: 'All', yes: 'Yes', no: 'No',
    none: 'None', optional: 'optional', required: 'required', details: 'Details', view: 'View', add: 'Add', create: 'Create', remove: 'Remove', apply: 'Apply', reset: 'Reset',
    copy: 'Copy', copied: 'Copied', download: 'Download', upload: 'Upload', logout: 'Sign out', settings: 'Settings', language: 'Language', more: 'More', select: 'Select',
    selected: '{count} selected', selectAll: 'Select all', selectRow: 'Select row', clearSelection: 'Clear selection', range: '{from}–{to} of {total}', prevPage: 'Previous page',
    nextPage: 'Next page', rowsPerPage: 'Rows', noResults: 'Nothing found', noResultsHint: 'Try a different search or adjust the filters.', error: 'Something went wrong',
    errorHint: "We couldn't load the data. Check your connection and try again.", savedFilters: 'Saved filters', saveFilter: 'Save current filter', filterName: 'Filter name',
    noSavedFilters: 'No saved filters yet', sortAsc: 'Ascending', sortDesc: 'Descending', sortBy: 'Sort by {column}', today: 'Today', last7: '7 days', last28: '28 days',
    last90: '90 days', last365: '1 year', day: 'Day', week: 'Week', month: 'Month', collapseSidebar: 'Collapse menu', expandSidebar: 'Expand menu', openMenu: 'Open menu',
    closeMenu: 'Close menu', commandPlaceholder: 'Search sections or actions…', commandEmpty: 'No matches', commandHint: 'Quick search', skipToContent: 'Skip to content',
    mockBanner: 'Sample data mode — API not connected', changedFrom: 'vs previous period', vsPrevious: 'vs previous period', perPage: '{count}', page: 'Page {page} of {total}',
    notAvailable: 'Not available', showTable: 'Table view', showChart: 'Chart view', account: 'Account', profile: 'Profile', help: 'Help', comingSoon: 'Coming soon',
    keyboardShortcuts: 'Keyboard shortcuts', dismiss: 'Dismiss', deleted: 'Deleted', updated: 'Updated', created: 'Created', unsavedChanges: 'You have unsaved changes', discard: 'Discard', mainNav: 'Main navigation', progress: 'Steps',
  },
  validation: {
    required: 'This field is required', phone: 'Use the format +998 XX XXX XX XX', code6: 'The code has 6 digits', email: 'Invalid email address', min: 'At least {min} characters',
    max: 'At most {max} characters', url: 'Link must start with https://', number: 'Enter a number', invalid: 'Invalid value',
  },
  validationCodes: {
    HOLDER_NAME_INVALID: 'Full name must be 3 to 120 characters', BANK_NAME_INVALID: 'Bank name must be 2 to 120 characters',
    ACCOUNT_NUMBER_INVALID: 'Enter a 20-digit account number or a 16-digit card number', MFO_INVALID: 'Bank code (MFO) must be 5 digits',
    INN_INVALID: 'Tax ID (INN) must be 9 digits',
  },
  auth: {
    title: 'Sign in', phone: 'Phone number', phoneHint: "We'll text you a verification code", getCode: 'Get code', code: 'Verification code', codeSentTo: 'We sent a 6-digit code to {phone}',
    resend: 'Resend code', resendIn: 'Resend in {sec}s', verify: 'Sign in', email: 'Email', password: 'Password', signIn: 'Sign in', byPhone: 'Phone', byEmail: 'Email',
    changePhone: 'Change number', mockHint: 'Sample mode: any number, code {code}', invalidCode: 'Invalid or expired code', invalidCredentials: 'Wrong email or password',
    turnstile: "Confirm you're not a robot", turnstileFailed: 'Verification failed, reload the page', sessionExpired: 'Your session expired, please sign in again', signedOut: 'You signed out',
    mfaTitle: 'Two-step verification', mfaBody: 'Enter the 6-digit code from your authenticator app or one of your backup codes.', mfaCode: 'App code or backup code', mfaVerify: 'Verify', mfaInvalid: 'Wrong code. Enter a fresh code from the app',
    persona: 'Sample user', secureNote: 'Your connection is secure. Never share your code.',
  },
  upload: {
    drop: 'Drop a file here or', browse: 'browse your computer', uploading: 'Uploading… {percent}%', done: 'Uploaded', failed: 'Upload failed', retry: 'Retry upload', cancel: 'Stop upload',
    invalidType: "This file type isn't accepted. Allowed: {types}", tooLarge: 'File is too large. Max: {max}', allowed: 'Formats: {types} · up to {max}', replace: 'Replace', checking: 'Checking…',
  },
  status: {
    calculated: 'Calculated', declined: 'Declined', draft: 'Draft', processing: 'Processing', in_review: 'In review', rejected: 'Rejected', scheduled: 'Scheduled', published: 'Published', taken_down: 'Taken down', pending: 'Pending',
    approved: 'Approved', active: 'Active', inactive: 'Inactive', invited: 'Invited', blocked: 'Blocked', signed: 'Signed', open: 'Open', paid: 'Paid', failed: 'Failed',
    succeeded: 'Succeeded', refunded: 'Refunded', paused: 'Paused', ended: 'Ended', resolved: 'Resolved', closed: 'Closed', expired: 'Expired',
  },
  mfaRecovery: {
    title: 'Recovery codes', body: 'If you lose your phone, enter one of these codes instead of an authenticator code. Each code works only once.',
    showOnceTitle: 'Save your recovery codes', showOnceBody: 'These codes are shown only now. Keep them somewhere safe — a password manager or a printed copy.',
    copyAll: 'Copy all', copied: 'Codes copied', download: 'Download (.txt)', fileHeader: 'ZoʻrNavo {product} — 2FA recovery codes',
    savedConfirm: "I've saved these codes somewhere safe", done: 'Done', remaining: '{count} of {total} codes left', none: 'No recovery codes yet',
    low: 'Only {count} recovery codes left. Generate new ones.', empty: "You're out of recovery codes. If you lose your phone you won't be able to sign in — generate new codes.",
    generatedAt: 'Generated: {date}', regenerate: 'Generate new codes', generate: 'Generate codes', regenerated: 'New recovery codes generated',
    regenerateHint: 'Generating a new set immediately invalidates the old codes.', useRecovery: 'Use a recovery code', useTotp: 'Enter authenticator code',
    recoveryLabel: 'Recovery code', recoveryHint: 'Enter one of the recovery codes you saved (e.g. {example}).', invalidFormat: 'A recovery code has 8 letters/digits',
    mfaOff: '2FA is off — recovery codes are issued when 2FA is turned on',
  },
  stepUp: {
    title: 'Confirm it’s you', description: 'This is a sensitive action. Enter the 6-digit code from your authenticator app to continue.', descriptionSms: 'Enter the code we texted you to continue.',
    code: 'Verification code', confirm: 'Confirm and continue', failed: 'Wrong code, try again', mockHint: 'Sample mode: any 6-digit code',
  },
  notFound: { title: 'Page not found', body: 'The link may be outdated or the page has moved.', home: 'Go to home' },
  idle: { title: 'Your session is about to end', body: "You've been inactive for a while. For security you'll be signed out in {sec} seconds.", stay: 'Stay signed in', logout: 'Sign out now' },
};
