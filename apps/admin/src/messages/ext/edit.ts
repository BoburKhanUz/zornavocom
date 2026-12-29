import type { DeepStrings } from '@zornavo/panel-ui';

/** Tahrirlash oynalari matnlari (banner, bosh sahifa, premyera, reklama, tarif, leybl, rol va h.k.). Asosiy lugʻatga `xEdit`. */
export const editUz = {
  locales: 'Qaysi tillarda koʻrinadi',
  allLocales: 'Barcha tillar',
  datesInvalid: 'Tugash vaqti boshlanishidan oldin boʻlmasin',
  deleted: 'Oʻchirildi',
  deleteTitle: '«{name}» oʻchirilsinmi?',
  range: '{min} dan {max} gacha butun son yozing',
  slug: 'Manzil',
  slugRule: 'Kichik lotin harflari, raqam va chiziqcha',
  slugError: 'Kamida 2 ta belgi: kichik lotin harflari, raqam va chiziqcha',
  banners: {
    edit: 'Bannerni tahrirlash',
    linkHint:
      'Ilova ichidagi havola: zornavo://playlist/<id>. playlist oʻrnida track, album, artist yoki video ham boʻladi',
    changeImage: 'Rasmni almashtirish',
  },
  home: {
    edit: 'Boʻlimni tahrirlash',
    deleteBody:
      'Boʻlim barcha tillarda bosh sahifadan olib tashlanadi. Vaqtincha kerak boʻlmasa, uni yashirib qoʻyish mumkin.',
  },
  premieres: {
    edit: 'Premyerani tahrirlash',
    target: 'Nima koʻrsatiladi',
    targets: {
      track: 'Trek',
      album: 'Albom',
      video: 'Video',
    },
    slotHint: 'Kichik raqam oldinroq turadi',
    deleteBody: 'U jadvaldan olib tashlanadi. Trek, albom yoki videoning oʻzi oʻchmaydi.',
  },
  ads: {
    edit: 'Kampaniyani tahrirlash',
    archive: 'Arxivlash',
    archived: 'Kampaniya arxivlandi',
    archiveTitle: '«{name}» arxivlansinmi?',
    archiveBody:
      'Reklama koʻrsatilmay qoladi va roʻyxatdan yoʻqoladi. Uni paneldan qaytarib boʻlmaydi.',
    editCreative: 'Kreativni tahrirlash',
  },
  plans: {
    edit: '{name} tarifini tahrirlash',
    sum: '{amount} soʻm',
    maxMembers: 'Necha kishi foydalanadi',
    periods: {
      day: 'Kunlik',
      week: 'Haftalik',
      month: 'Oylik',
      year: 'Yillik',
    },
    price: {
      day: 'Kunlik narx, soʻm',
      week: 'Haftalik narx, soʻm',
      month: 'Oylik narx, soʻm',
      year: 'Yillik narx, soʻm',
    },
  },
  promo: {
    edit: '{code} promokodini tahrirlash',
    plans: 'Qaysi tariflarga',
    plansHint: 'Hech biri belgilanmasa, barcha tariflarga ishlaydi',
    allPlans: 'Barcha tariflar',
    limit: 'Necha marta ishlatish mumkin',
    limitHint: 'Boʻsh qolsa, cheklanmaydi',
    limitBelowUsed: 'Kod {count} marta ishlatilgan, limit bundan kam boʻlmaydi',
    expires: 'Oxirgi kuni',
    expiresHint: 'Shu kun oxirigacha ishlaydi. Boʻsh qolsa, muddatsiz',
  },
  label: {
    edit: 'Leyblni tahrirlash',
    suspended: 'Toʻxtatilgan',
    nameError: 'Nom 2 tadan 160 tagacha belgi boʻlsin',
    inn: 'Yangi STIR',
    innHint: 'Hozirgi: {inn}. Boʻsh qolsa, oʻzgarmaydi',
    innEmpty: 'Hozircha yozilmagan',
    innError: 'STIR 9 ta raqamdan iborat',
  },
  admins: {
    roles: 'Rollarni oʻzgartirish',
    title: 'Rollar: {name}',
    submit: 'Tasdiqqa yuborish',
    sent: 'Rollar boshqa admin tasdiqlagach almashadi',
    atLeastOne: 'Kamida bitta rol tanlang',
  },
  push: {
    edit: 'Qoralamani tahrirlash',
    editing: '«{name}» qoralamasi ochildi',
    copied: '«{name}» nusxasi. Asl xabar oʻzgarmaydi, kerak boʻlmasa uni roʻyxatdan bekor qiling',
    copy: 'Nusxa olish',
    saveDraft: 'Qoralama qilib saqlash',
    draftSaved: 'Qoralama saqlandi',
    filters: 'Faqat shu til va tariflarga boradi: {list}',
  },
  pages: {
    newHint: 'Sahifa qoralama boʻlib ochiladi. Matnini keyin 4 tilda yozasiz.',
    toDraft: 'Qoralamaga qaytarish',
    nowDraft: 'Sahifa qoralamaga qaytarildi',
    slugHint: 'Oʻzgarsa, eski havolalar ishlamay qoladi',
    slugLegal: 'Huquqiy hujjat manzili oʻzgarmaydi',
  },
  track: {
    edit: 'Trekni tahrirlash',
    isrcHint: 'Masalan: UZ-ABC-26-00001',
    isrcError: 'ISRC 12 ta belgi: UZ-ABC-26-00001',
    noGenre: 'Janrsiz',
    explicit: '18+ kontent',
  },
  genre: {
    edit: 'Janrni tahrirlash',
    slugHint: 'Oʻzgarsa, janrning eski havolalari ishlamay qoladi',
  },
  roles: {
    edit: 'Rolni tahrirlash',
    deleteBody: 'Rol butunlay oʻchadi. Aʼzosi bor rolni oʻchirib boʻlmaydi.',
  },
  flags: {
    emptyAll: 'Belgilanmasa, hammaga tegishli',
    deleteBody: 'Bayroq butunlay oʻchadi. Shundan keyin ilova oʻzining standart holatida ishlaydi.',
  },
};

export const editRu: DeepStrings<typeof editUz> = {
  locales: 'На каких языках показывать',
  allLocales: 'Все языки',
  datesInvalid: 'Окончание не может быть раньше начала',
  deleted: 'Удалено',
  deleteTitle: 'Удалить «{name}»?',
  range: 'Введите целое число от {min} до {max}',
  slug: 'Адрес',
  slugRule: 'Строчные латинские буквы, цифры и дефис',
  slugError: 'Минимум 2 символа: строчные латинские буквы, цифры и дефис',
  banners: {
    edit: 'Изменить баннер',
    linkHint:
      'Ссылка внутри приложения: zornavo://playlist/<id>. Вместо playlist можно track, album, artist или video',
    changeImage: 'Заменить изображение',
  },
  home: {
    edit: 'Изменить раздел',
    deleteBody:
      'Раздел исчезнет с главной на всех языках. Если он не нужен временно, его можно скрыть.',
  },
  premieres: {
    edit: 'Изменить премьеру',
    target: 'Что показывать',
    targets: {
      track: 'Трек',
      album: 'Альбом',
      video: 'Видео',
    },
    slotHint: 'Меньший номер стоит раньше',
    deleteBody: 'Запись исчезнет из расписания. Сам трек, альбом или видео останется.',
  },
  ads: {
    edit: 'Изменить кампанию',
    archive: 'В архив',
    archived: 'Кампания в архиве',
    archiveTitle: 'Отправить «{name}» в архив?',
    archiveBody:
      'Реклама перестанет показываться и пропадёт из списка. Вернуть её через панель нельзя.',
    editCreative: 'Изменить креатив',
  },
  plans: {
    edit: 'Изменить тариф «{name}»',
    sum: '{amount} сум',
    maxMembers: 'Сколько человек',
    periods: {
      day: 'За день',
      week: 'За неделю',
      month: 'За месяц',
      year: 'За год',
    },
    price: {
      day: 'Цена за день, сум',
      week: 'Цена за неделю, сум',
      month: 'Цена за месяц, сум',
      year: 'Цена за год, сум',
    },
  },
  promo: {
    edit: 'Изменить промокод {code}',
    plans: 'Для каких тарифов',
    plansHint: 'Если ничего не выбрано, действует для всех тарифов',
    allPlans: 'Все тарифы',
    limit: 'Сколько раз можно использовать',
    limitHint: 'Если пусто, без ограничений',
    limitBelowUsed: 'Код уже использован {count} раз, лимит не может быть меньше',
    expires: 'Последний день',
    expiresHint: 'Действует до конца этого дня. Если пусто, бессрочно',
  },
  label: {
    edit: 'Изменить лейбл',
    suspended: 'Приостановлен',
    nameError: 'Название: от 2 до 160 символов',
    inn: 'Новый ИНН',
    innHint: 'Сейчас: {inn}. Если пусто, не изменится',
    innEmpty: 'Пока не указан',
    innError: 'ИНН состоит из 9 цифр',
  },
  admins: {
    roles: 'Изменить роли',
    title: 'Роли: {name}',
    submit: 'Отправить на подтверждение',
    sent: 'Роли изменятся после подтверждения другим админом',
    atLeastOne: 'Выберите хотя бы одну роль',
  },
  push: {
    edit: 'Изменить черновик',
    editing: 'Открыт черновик «{name}»',
    copied:
      'Копия «{name}». Исходное сообщение не изменится, при необходимости отмените его в списке',
    copy: 'Создать копию',
    saveDraft: 'Сохранить черновик',
    draftSaved: 'Черновик сохранён',
    filters: 'Уйдёт только для этих языков и тарифов: {list}',
  },
  pages: {
    newHint: 'Страница откроется черновиком. Текст на 4 языках добавите потом.',
    toDraft: 'Вернуть в черновик',
    nowDraft: 'Страница снова черновик',
    slugHint: 'Если изменить, старые ссылки перестанут работать',
    slugLegal: 'Адрес юридического документа не меняется',
  },
  track: {
    edit: 'Изменить трек',
    isrcHint: 'Например: UZ-ABC-26-00001',
    isrcError: 'ISRC состоит из 12 символов: UZ-ABC-26-00001',
    noGenre: 'Без жанра',
    explicit: 'Контент 18+',
  },
  genre: {
    edit: 'Изменить жанр',
    slugHint: 'Если изменить, старые ссылки на жанр перестанут работать',
  },
  roles: {
    edit: 'Изменить роль',
    deleteBody: 'Роль будет удалена навсегда. Роль, назначенную сотрудникам, удалить нельзя.',
  },
  flags: {
    emptyAll: 'Если не выбрано, действует для всех',
    deleteBody:
      'Флаг будет удалён навсегда. После этого приложение работает по своим настройкам по умолчанию.',
  },
};

export const editEn: DeepStrings<typeof editUz> = {
  locales: 'Shown in languages',
  allLocales: 'All languages',
  datesInvalid: 'The end cannot be before the start',
  deleted: 'Deleted',
  deleteTitle: 'Delete “{name}”?',
  range: 'Enter a whole number from {min} to {max}',
  slug: 'Address',
  slugRule: 'Lowercase Latin letters, digits and hyphens',
  slugError: 'At least 2 characters: lowercase Latin letters, digits and hyphens',
  banners: {
    edit: 'Edit banner',
    linkHint:
      'A link inside the app: zornavo://playlist/<id>. You can also use track, album, artist or video',
    changeImage: 'Replace image',
  },
  home: {
    edit: 'Edit section',
    deleteBody:
      'The section will be removed from the home page in every language. If you only need to pause it, hide it instead.',
  },
  premieres: {
    edit: 'Edit premiere',
    target: 'What to show',
    targets: {
      track: 'Track',
      album: 'Album',
      video: 'Video',
    },
    slotHint: 'Lower numbers come first',
    deleteBody: 'It will be removed from the schedule. The track, album or video itself stays.',
  },
  ads: {
    edit: 'Edit campaign',
    archive: 'Archive',
    archived: 'Campaign archived',
    archiveTitle: 'Archive “{name}”?',
    archiveBody:
      'The ad will stop showing and leave the list. You cannot bring it back from the panel.',
    editCreative: 'Edit creative',
  },
  plans: {
    edit: 'Edit {name} plan',
    sum: '{amount} UZS',
    maxMembers: 'Number of people',
    periods: {
      day: 'Daily',
      week: 'Weekly',
      month: 'Monthly',
      year: 'Yearly',
    },
    price: {
      day: 'Daily price, UZS',
      week: 'Weekly price, UZS',
      month: 'Monthly price, UZS',
      year: 'Yearly price, UZS',
    },
  },
  promo: {
    edit: 'Edit promo code {code}',
    plans: 'For which plans',
    plansHint: 'If none are selected, it works for all plans',
    allPlans: 'All plans',
    limit: 'Usage limit',
    limitHint: 'Leave empty for no limit',
    limitBelowUsed: 'The code has been used {count} times, so the limit cannot be lower',
    expires: 'Last day',
    expiresHint: 'Works until the end of this day. Leave empty for no end date',
  },
  label: {
    edit: 'Edit label',
    suspended: 'Suspended',
    nameError: 'The name must be 2 to 160 characters',
    inn: 'New tax ID (INN)',
    innHint: 'Current: {inn}. Leave empty to keep it',
    innEmpty: 'Not set yet',
    innError: 'The tax ID has 9 digits',
  },
  admins: {
    roles: 'Change roles',
    title: 'Roles: {name}',
    submit: 'Send for approval',
    sent: 'Roles will change once another admin approves',
    atLeastOne: 'Choose at least one role',
  },
  push: {
    edit: 'Edit draft',
    editing: 'Draft “{name}” is open',
    copied:
      'A copy of “{name}”. The original stays as is; cancel it in the list if you no longer need it',
    copy: 'Make a copy',
    saveDraft: 'Save as draft',
    draftSaved: 'Draft saved',
    filters: 'Goes only to these languages and plans: {list}',
  },
  pages: {
    newHint: 'The page opens as a draft. You add the text in 4 languages next.',
    toDraft: 'Back to draft',
    nowDraft: 'The page is a draft again',
    slugHint: 'If you change it, old links will stop working',
    slugLegal: 'The address of a legal document cannot be changed',
  },
  track: {
    edit: 'Edit track',
    isrcHint: 'For example: UZ-ABC-26-00001',
    isrcError: 'An ISRC has 12 characters: UZ-ABC-26-00001',
    noGenre: 'No genre',
    explicit: 'Explicit content (18+)',
  },
  genre: {
    edit: 'Edit genre',
    slugHint: 'If you change it, old links to the genre will stop working',
  },
  roles: {
    edit: 'Edit role',
    deleteBody:
      'The role will be deleted for good. A role that still has members cannot be deleted.',
  },
  flags: {
    emptyAll: 'If none are selected, it applies to everyone',
    deleteBody: 'The flag will be deleted for good. After that the app uses its own default.',
  },
};
