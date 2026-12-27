import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { localUrlKeys } from './public-url';

const SRC = join(__dirname, '..');
const compose = readFileSync(join(__dirname, '../../../../infra/prod/docker-compose.yml'), 'utf8');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
  (f) => /(config|env\.schema)\.ts$/.test(f) && !f.endsWith('.spec.ts'),
);

/**
 * Production compose'da `env_file` yo'q: konteynerga faqat yozilgan o'zgaruvchilar boradi. Unutilgani jimgina dev standartini
 * oladi — BILLING_WEB_RETURN_URL (to'lovdan keyin localhost) va *_IP_ALLOWLIST (webhook'lar rad) shunday qolib ketgan edi.
 */
describe('production compose API sozlamalariga mos', () => {
  const required = new Set<string>();
  for (const f of files) {
    const code = readFileSync(join(SRC, f), 'utf8');
    for (const [, key] of code.matchAll(/^\s+([A-Z][A-Z0-9_]+):[^\n]*default\('[^']*localhost/gm))
      required.add(key!);
    for (const [, key] of code.matchAll(/^\s+([A-Z0-9_]+_IP_ALLOWLIST): csv/gm)) required.add(key!);
  }

  it("qidiruv ishlaydi (bo'sh ro'yxat bilan yashil bo'lib qolmasin)", () => {
    expect([...required]).toEqual(
      expect.arrayContaining(['BILLING_WEB_RETURN_URL', 'PAYME_IP_ALLOWLIST', 'CDN_PUBLIC_URL']),
    );
  });

  it.each([...required].filter((k) => k !== 'API_PORT'))('%s konteynerga uzatiladi', (key) => {
    expect(compose).toMatch(new RegExp(`^\\s+${key}:`, 'm'));
  });

  it('web: ilova havolalari (APP_LINKS_*) ham uzatiladi', () => {
    const web = readFileSync(join(SRC, '../../web/src/lib/app-links.ts'), 'utf8');
    const keys = new Set([...web.matchAll(/env\.(APP_LINKS_[A-Z0-9_]+)/g)].map((m) => m[1]!));
    expect(keys.size).toBeGreaterThan(0);
    for (const key of keys) expect(compose).toMatch(new RegExp(`^\\s+${key}:`, 'm'));
  });

  it('localhost faqat serverda rad etiladi', () => {
    const url = { X: 'http://localhost:3000/premium/return' };
    expect(localUrlKeys({ NODE_ENV: 'production', APP_ENV: 'production', ...url }, ['X'])).toEqual([
      'X',
    ]);
    expect(localUrlKeys({ NODE_ENV: 'development', APP_ENV: 'local', ...url }, ['X'])).toEqual([]);
    expect(
      localUrlKeys({ NODE_ENV: 'production', APP_ENV: 'production', X: 'https://zornavo.com' }, [
        'X',
      ]),
    ).toEqual([]);
  });
});
