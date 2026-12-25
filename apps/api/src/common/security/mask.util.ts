/** +998901234567 → +99890***4567 (loglar uchun). */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  if (phone.length < 8) return '***';
  return `${phone.slice(0, 6)}***${phone.slice(-4)}`;
}

/** user@example.com → u***@example.com */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return '';
  const [name, domain] = email.split('@');
  if (!domain) return '***';
  return `${name.slice(0, 1)}***@${domain}`;
}

/** Pino `redact` yo'llari: tokenlar, parollar, OTP kodlar hech qachon logga tushmaydi. */
export const LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.code',
  '*.otp',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.idToken',
  '*.captchaToken',
  '*.secret',
  '*.hash',
];

/**
 * Log uchun so'rov yo'li: query olib tashlanadi va yo'ldagi maxfiy havola tokenlari (oila taklifi
 * `/billing/invites/:token`, yopiq pleylist havolasi `/playlists/shared/:token`) yashiriladi — ular egasiga kirish beradi.
 */
export function logSafePath(url: string | undefined): string | undefined {
  return url
    ?.split('?')[0]
    .replace(/\/(billing\/invites|playlists\/shared)\/[^/]+/, '/$1/[REDACTED]');
}
