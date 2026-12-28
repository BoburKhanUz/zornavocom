/** Ommaviy import: jadvalni papkadan avtomatik tuzish matnlari. */
export const importTableUz = {
  title: 'Jadvalni avtomatik tuzish',
  hint: 'Papka nomlaridan sanʼatkor, reliz va qoʻshiq nomlari olinadi. Keyin faylni yuklab olib, Excelda tuzatishingiz mumkin.',
  layout: 'Papka tuzilishi',
  layouts: {
    albums: 'Sanʼatkor / Albom / qoʻshiqlar',
    singles: 'Sanʼatkor / qoʻshiqlar (har biri singl)',
  },
  choose: 'Janrni tanlang',
  cols: { artist: 'Sanʼatkor', release: 'Reliz', track: 'Qoʻshiq' },
  summary: '{artists} ta sanʼatkor, {releases} ta reliz, {tracks} ta qoʻshiq.',
  noCover: '{count} ta qoʻshiqda muqova topilmadi.',
  make: 'Jadval tuzish',
  made: 'Jadval tayyor. Endi «Tekshirish» ni bosing',
  download: 'Jadvalni yuklab olish',
};
export const importTableRu = {
  title: 'Составить таблицу автоматически',
  hint: 'Артист, релиз и названия песен берутся из имён папок и файлов. Затем таблицу можно скачать и поправить в Excel.',
  layout: 'Структура папок',
  layouts: { albums: 'Артист / Альбом / песни', singles: 'Артист / песни (каждая — сингл)' },
  choose: 'Выберите жанр',
  cols: { artist: 'Артист', release: 'Релиз', track: 'Песня' },
  summary: 'Артистов: {artists}, релизов: {releases}, песен: {tracks}.',
  noCover: 'Без обложки песен: {count}.',
  make: 'Составить таблицу',
  made: 'Таблица готова. Теперь нажмите «Проверить»',
  download: 'Скачать таблицу',
};
export const importTableEn = {
  title: 'Build the table automatically',
  hint: 'Artist, release and song names come from the folder and file names. You can then download the table and fix it in Excel.',
  layout: 'Folder structure',
  layouts: { albums: 'Artist / Album / songs', singles: 'Artist / songs (each one a single)' },
  choose: 'Choose a genre',
  cols: { artist: 'Artist', release: 'Release', track: 'Song' },
  summary: '{artists} artists, {releases} releases, {tracks} songs.',
  noCover: '{count} songs have no cover.',
  make: 'Build table',
  made: 'The table is ready. Now press Check',
  download: 'Download table',
};
