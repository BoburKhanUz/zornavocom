/**
 * O'zbek lotin yozuvidan kirillga transliteratsiya — UI matnlari uchun (lug'atlarni generatsiya qilish,
 * admin tarjimalar sahifasidagi "kirillni to'ldirish"). Qidiruv normallashtirishi API'da alohida.
 *
 * O'zgarmaydi: `{param}` va ICU (`{n, plural, one {…}}`) sintaksisi, `<b>` teglari, URL, email,
 * brend/texnik so'zlar (PROTECTED) va katta harfli qisqartmalar (CAPS_TRANSLIT dagilardan tashqari).
 * Qoidalar: oʻ/gʻ → ў/ғ, sh/ch → ш/ч, ye/yo/yu/ya → е/ё/ю/я, so'z boshida va unlidan keyin e → э,
 * tutuq belgisi → ъ, s'h → сҳ; -tsiya/-ksiya → -ция/-кция; ruscha o'zlashmalar uchun so'z o'zaklari jadvali.
 */

const APOS_CHARS = "'‘’ʻʼ`";
const APOS = /['‘’ʻʼ`]/;
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'ў']);
const SINGLE: Record<string, string> = {
  a: 'а',
  b: 'б',
  c: 'ц',
  d: 'д',
  f: 'ф',
  g: 'г',
  h: 'ҳ',
  i: 'и',
  j: 'ж',
  k: 'к',
  l: 'л',
  m: 'м',
  n: 'н',
  o: 'о',
  p: 'п',
  q: 'қ',
  r: 'р',
  s: 'с',
  t: 'т',
  u: 'у',
  v: 'в',
  w: 'в',
  x: 'х',
  y: 'й',
  z: 'з',
};

/** Transliteratsiya qilinmaydigan so'zlar (brendlar, texnik atamalar) — kichik harfda. */
export const TRANSLIT_PROTECTED = new Set([
  // Brend: ko'rinadigan nom "ZoʻrNavo" (lotincha qoladi, kirillga o'girilmaydi), texnik nom "zornavo".
  'zoʻrnavo',
  "zo'rnavo",
  'zo‘rnavo',
  'zo’rnavo',
  'zornavo',
  'click',
  'payme',
  'uzum',
  'humo',
  'uzcard',
  'eskiz',
  'playmobile',
  'onlinegroup',
  'telegram',
  'instagram',
  'youtube',
  'tiktok',
  'facebook',
  'visa',
  'mastercard',
  'google',
  'apple',
  'authenticator',
  'turnstile',
  'cloudflare',
  'ios',
  'android',
  'web',
  'spotify',
  'e-imzo',
  'premium',
  'duo',
  'family',
  'student',
  'individual',
  'wrapped',
  'lossless',
  'hls',
  'aac',
  'flac',
  'wav',
  'mp3',
  'lufs',
  'totp',
  'qr',
  'cdn',
  'api',
  'url',
  'email',
  'e-mail',
  'webhook',
  'expo',
  'push',
  'endpoint',
  'bucket',
  'site',
  'key',
  'secret',
  'client',
  'markdown',
  'id',
  'kbps',
  'kb',
  'mb',
  'gb',
  'tb',
  'hz',
  'khz',
  'db',
  'px',
  'ms',
  'studio',
  'enter',
  'esc',
  'space',
  'ctrl',
  'shift',
  'tab',
  'alt',
  'backspace',
  'delete',
  'home',
  'end',
  'cmd',
  'feat',
  'ft',
  'remix',
  'octo',
  'service',
  'access',
  'callback',
  'unique',
  'true',
  'false',
  'null',
  'wi-fi',
  'wifi',
  'churn',
  'captcha',
  '1password',
  'password',
]);
/** Katta harfli qisqartmalardan transliteratsiya qilinadiganlari. */
const CAPS_TRANSLIT = new Set(['STIR', 'SMS', 'MFO', 'INN', 'IP', 'JSHSHIR', 'PINFL', 'ID']);

/**
 * Ruscha o'zlashmalar: lotin yozuvidan to'g'ri kirill shaklini chiqarib bo'lmaydi (ц, ь, ъ, я).
 * So'z boshidagi o'zak almashtiriladi, qolgani odatdagi qoida bilan. Kichik harfda, uzunroq o'zak birinchi.
 */
const STEMS: [string, string][] = (
  [
    ['sentabr', 'сентябр'],
    ['oktabr', 'октябр'],
    ['premyer', 'премьер'],
    ['kompyuter', 'компьютер'],
    ['obyekt', 'объект'],
    ['subyekt', 'субъект'],
    ['podyezd', 'подъезд'],
    ['konsert', 'концерт'],
    ['litsenz', 'лиценз'],
    ['litsey', 'лицей'],
    ['sertifikat', 'сертификат'],
    ['kvitansiya', 'квитанция'],
    ['distansiya', 'дистанция'],
    ['instansiya', 'инстанция'],
    ['stansiya', 'станция'],
    ['tendensiya', 'тенденция'],
    ['konferensiya', 'конференция'],
    ['respublika', 'республика'],
    ['sensor', 'сенсор'],
    ['senariy', 'сценарий'],
    ['sena', 'сцена'],
    ['protsent', 'процент'],
    ['protsess', 'процесс'],
    ['protsedura', 'процедура'],
    ['dotsent', 'доцент'],
    ['kalsiy', 'кальций'],
    ['albom', 'альбом'],
    ['film', 'фильм'],
    ['fayl', 'файл'],
    ['signal', 'сигнал'],
    ['cookie', 'куки'],
    ['inbox', 'инбокс'],
    ['offline', 'офлайн'],
    ['online', 'онлайн'],
    ['oktyabr', 'октябр'],
    ['sentyabr', 'сентябр'],
    ['yanvar', 'январ'],
    ['fevral', 'феврал'],
    ['aprel', 'апрел'],
    ['iyun', 'июн'],
    ['iyul', 'июл'],
    ['noyabr', 'ноябр'],
    ['dekabr', 'декабр'],
    ['avgust', 'август'],
    ['moderator', 'модератор'],
    ['shtamp', 'штамп'],
    ['shtat', 'штат'],
    ['shtraf', 'штраф'],
    ['tsikl', 'цикл'],
    ['tsent', 'цент'],
    ['tsifr', 'цифр'],
  ] as [string, string][]
).sort((a, b) => b[0].length - a[0].length);

function isUpper(ch: string) {
  return ch !== ch.toLowerCase() && ch === ch.toUpperCase();
}

function applyCase(piece: string, upper: boolean) {
  return upper ? piece.toUpperCase() : piece;
}

function convertWord(word: string): string {
  const lower = word.toLowerCase();
  const allCaps = word.length > 1 && word === word.toUpperCase();
  let out = '';
  let i = 0;
  let prev = '';
  for (const [lat, cyr] of STEMS) {
    if (lower.startsWith(lat)) {
      out = allCaps
        ? cyr.toUpperCase()
        : isUpper(word[0])
          ? cyr[0].toUpperCase() + cyr.slice(1)
          : cyr;
      i = lat.length;
      prev = lat[lat.length - 1];
      break;
    }
  }
  while (i < lower.length) {
    const c = lower[i];
    const n = lower[i + 1] ?? '';
    const n2 = lower[i + 2] ?? '';
    let piece: string;
    let step = 1;
    const rest = lower.slice(i);
    if ((c === 'o' || c === 'g') && APOS.test(n)) {
      piece = c === 'o' ? 'ў' : 'ғ';
      step = 2;
    } else if (c === 's' && APOS.test(n) && n2 === 'h') {
      piece = 'сҳ';
      step = 3;
    } else if (rest.startsWith('tsiya') || rest.startsWith('tsion')) {
      piece = 'ц';
      step = 2;
    } else if (rest.startsWith('ksiya') || rest.startsWith('ksion')) {
      piece = 'кц';
      step = 2;
    } else if (c === 's' && n === 'h') {
      piece = 'ш';
      step = 2;
    } else if (c === 'c' && n === 'h') {
      piece = 'ч';
      step = 2;
    } else if (c === 'y' && n === 'o' && APOS.test(n2)) {
      piece = 'й';
    } else if (c === 'y' && (n === 'o' || n === 'u' || n === 'a' || n === 'e')) {
      piece = { o: 'ё', u: 'ю', a: 'я', e: 'е' }[n]!;
      step = 2;
    } else if (c === 'e') {
      piece = i === 0 || VOWELS.has(prev) ? 'э' : 'е';
    } else if (APOS.test(c)) {
      piece = 'ъ';
    } else {
      piece = SINGLE[c] ?? word[i];
    }
    const upper = allCaps || isUpper(word[i]);
    // Digraf so'z boshida bosh harf bilan ("Sh", "Ch"): faqat birinchi harf katta
    out +=
      piece.length > 1 && !allCaps
        ? applyCase(piece[0], upper) + piece.slice(1)
        : applyCase(piece, upper);
    prev = piece === 'ў' ? 'ў' : step > 1 ? lower[i + step - 1] : c;
    i += step;
  }
  return out;
}

/** Himoyalangan bo'laklar: placeholder/ICU sintaksisi, teglar, URL, email, ko'p so'zli brend nomlari. */
const SEGMENTS = new RegExp(
  [
    String.raw`\{\s*\w+\s*\}`, // {name}
    String.raw`\{\s*\w+\s*,\s*\w+\s*,?`, // {count, plural,
    String.raw`\b(?:zero|one|two|few|many|other)\s*\{|=\d+\s*\{`, // ICU variant kalitlari
    String.raw`\{\{\s*\w+\s*\}\}`, // i18next {{name}}
    String.raw`<\/?\w+\s*\/?>`, // <b>, </b>, <br/>
    String.raw`https?:\/\/\S+`,
    String.raw`[\w.+-]+@[\w-]+\.[\w.-]+`,
    String.raw`(?:Zo[ʻ'‘’]rNavo|Zornavo)(?:\s+(?:Studio|Admin|Premium|Wrapped))?`,
    String.raw`Sign in with Apple|Google Play|App Store`,
    String.raw`\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+(?:=\S+)?`, // snake_case / ENV_NAME=qiymat identifikatorlar
    String.raw`\b[a-z]+[A-Z][A-Za-z0-9]*\b`, // camelCase identifikatorlar
    String.raw`\[[^\]\n]{1,40}\]`, // [mm:ss.xx] kabi format namunalari
  ].join('|'),
  'g',
);

const WORD = new RegExp(
  `[A-Za-z]+(?:[${APOS_CHARS}][A-Za-z]+)*(?:-[A-Za-z]+)*[${APOS_CHARS}]?`,
  'g',
);

function convertPlain(seg: string): string {
  return seg.replace(WORD, (w) => {
    // Chiziqcha bilan yozilgan so'zlar (masalan, "e-imzo", "ism-sharif") — qismlarga bo'lib
    if (w.includes('-') && !TRANSLIT_PROTECTED.has(w.toLowerCase()))
      return w
        .split('-')
        .map((p) => convertToken(p))
        .join('-');
    return convertToken(w);
  });
}

/** Himoyalangan so'z + o'zbekcha qo'shimcha: "emailni", "Telegram'da", "ZoʻrNavo'ga" → o'zak o'zgarmaydi. */
const PROTECTED_STEMS = [...TRANSLIT_PROTECTED]
  .filter((w) => w.length >= 4 && !w.includes('-'))
  .sort((a, b) => b.length - a.length);

function convertToken(w: string): string {
  const bare = w.replace(/['‘’ʻʼ`]$/, '');
  if (!bare) return w;
  if (TRANSLIT_PROTECTED.has(bare.toLowerCase())) return w;
  // Qisqartma + qo'shimcha: "API'da", "ISRC'ni", "SMS'ga" — qisqartma (yoki uning kirill shakli) + apostrof + qo'shimcha
  const abbr = /^([A-Z0-9]{2,})(['‘’ʻʼ`])([a-z]{1,8})$/.exec(bare);
  if (abbr)
    return (
      (CAPS_TRANSLIT.has(abbr[1]) ? convertWord(abbr[1]) : abbr[1]) +
      abbr[2] +
      convertWord(abbr[3]) +
      w.slice(bare.length)
    );
  const lower = bare.toLowerCase();
  const stem = PROTECTED_STEMS.find(
    (p) => lower.startsWith(p) && /^['‘’ʻʼ`]?[a-z]{1,8}$/.test(lower.slice(p.length)),
  );
  if (stem) {
    const rest = w.slice(stem.length);
    const apos = APOS.test(rest[0] ?? '') ? rest[0] : '';
    return w.slice(0, stem.length) + apos + convertWord(rest.slice(apos.length));
  }
  if (bare.length > 1 && bare === bare.toUpperCase() && !CAPS_TRANSLIT.has(bare)) return w;
  return convertWord(w);
}

/** O'zbek lotin yozuvidan kirillga. */
export function latnToCyrl(text: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(SEGMENTS)) {
    out += convertPlain(text.slice(last, m.index)) + m[0];
    last = m.index! + m[0].length;
  }
  return out + convertPlain(text.slice(last));
}

/** Ichma-ich lug'atni transliteratsiya qiladi (satr qiymatlari). */
export function translitMessages<T>(m: T, overrides: Record<string, string> = {}, prefix = ''): T {
  if (typeof m === 'string') return (overrides[prefix] ?? latnToCyrl(m)) as T;
  if (Array.isArray(m))
    return m.map((v, i) =>
      translitMessages(v, overrides, prefix ? `${prefix}.${i}` : String(i)),
    ) as T;
  if (m && typeof m === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(m))
      out[k] = translitMessages(v, overrides, prefix ? `${prefix}.${k}` : k);
    return out as T;
  }
  return m;
}
