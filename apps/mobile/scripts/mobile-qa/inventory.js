#!/usr/bin/env node
/** Ekranlar ro'yxatini `screens.js` dan yaratadi: docs/mobile-qa/MOBILE_SCREEN_INVENTORY.md */
const path = require('path');
const fs = require('fs');
const { ROOT } = require('./lib');
const { SCREENS } = require('./screens');
const yes = (v) => (v ? 'ha' : '—');
const walk = (d) =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => path.relative(path.join(ROOT, 'src/components'), f))
    .sort();
const files = [...new Set(SCREENS.map((s) => s.file))];
const components = walk(path.join(ROOT, 'src/components'));
const md = [
  '# Mobil ekranlar inventari',
  '',
  "`node apps/mobile/scripts/mobile-qa/inventory.js` yaratadi — qo'lda tahrirlanmaydi. `npm run mobile:qa:check` yangi marshrut",
  "ro'yxatga qo'shilmagan bo'lsa yiqiladi.",
  '',
  `Marshrutlar: ${files.length}. Tekshiriladigan holatlar: ${SCREENS.length}.`,
  '',
  "| Holat | Fayl (`src/app/`) | Manzil | Kim | Yuklanish/bo'sh/xato | Klaviatura | Varaq |",
  '|---|---|---|---|---|---|---|',
  ...SCREENS.map(
    (s) =>
      `| ${s.id} | \`${s.file}.tsx\` | \`${s.route}\` | ${s.guest ? 'mehmon' : s.persona || 'foydalanuvchi'} | ${yes(s.states)} | ${yes(s.keyboard)} | ${yes(s.sheet)} |`,
  ),
  '',
  `## Umumiy komponentlar (${components.length})`,
  '',
  '`src/components/`: ' + components.map((c) => `\`${c}\``).join(', ') + '.',
  '',
];
fs.writeFileSync(path.join(ROOT, '../../docs/mobile-qa/MOBILE_SCREEN_INVENTORY.md'), md.join('\n'));
