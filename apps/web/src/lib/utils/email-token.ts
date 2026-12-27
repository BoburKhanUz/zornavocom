/** SEC2-N07: emaildagi havola tokeni URL fragmentida (`#token=...`). Format noto'g'ri bo'lsa — bo'sh satr. */
export function tokenFromHash(hash: string): string {
  const v = new URLSearchParams(hash.replace(/^#/, '')).get('token');
  return v && /^[A-Za-z0-9_-]{32,128}$/.test(v) ? v : '';
}
