#!/usr/bin/env node
/** Tez statik tekshiruv: har bir marshrut auditga kirganmi, Maestro oqimlaridagi testID lar kodda bormi, konfiguratsiya. */
const fs = require('fs'),
  path = require('path');
const { ROOT, matrix } = require('./lib');
const { SCREENS } = require('./screens');
const errors = [];
const walk = (d) =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

const app = path.join(ROOT, 'src/app');
const routes = walk(app)
  .map((f) => path.relative(app, f).replace(/\.tsx?$/, ''))
  .filter((r) => !/(_layout|\+native-intent)$/.test(r));
const covered = new Set(SCREENS.map((s) => s.file));
for (const r of routes)
  if (!covered.has(r))
    errors.push(
      `Audit ro'yxatida yo'q ekran: src/app/${r}.tsx (scripts/mobile-qa/screens.js ga qo'shing)`,
    );
for (const f of covered)
  if (!routes.includes(f)) errors.push(`screens.js dagi fayl mavjud emas: ${f}`);
const ids = SCREENS.map((s) => s.id);
if (new Set(ids).size !== ids.length) errors.push('screens.js: takrorlangan id');

const src = walk(path.join(ROOT, 'src'))
  .filter((f) => f.endsWith('.tsx') && !f.includes('__tests__'))
  .map((f) => fs.readFileSync(f, 'utf8'))
  .join('\n');
// Android bir qatorda qisqargan (…) `textAlign: 'center'` matnning bosh harfini kesadi — brauzer buni ko'rsatmaydi.
for (const f of walk(path.join(ROOT, 'src')).filter((x) => x.endsWith('.tsx'))) {
  const code = fs.readFileSync(f, 'utf8');
  const centered = [...code.matchAll(/(\w+): \{[^{}]*textAlign: 'center'[^{}]*\}/g)].map(
    (m) => m[1],
  );
  for (const [tag] of code.matchAll(/<(?:Animated\.)?Text\b[^>]*?numberOfLines=\{1\}[^>]*?>/g))
    if (
      tag.includes("textAlign: 'center'") ||
      centered.some((c) => new RegExp(`styles\\.${c}\\b`).test(tag))
    )
      errors.push(
        `${path.relative(ROOT, f)}: numberOfLines={1} + textAlign: 'center' — markazlashni konteynerga bering`,
      );
}
// Qator ko'chishi: Yoga (Android/iOS) `flexShrink: 1` elementni `minWidth` siz keyingi qatorga o'tkazmaydi, siqib matnni bo'lib
// yuboradi — brauzer esa ko'chiradi, shuning uchun brauzer auditi buni ko'rmaydi.
for (const f of walk(path.join(ROOT, 'src')).filter((x) => x.endsWith('.tsx'))) {
  const code = fs.readFileSync(f, 'utf8');
  for (const [, name, body] of code.matchAll(/(\w+): \{([^{}]*)\}/g))
    if (/flexGrow: 1\b/.test(body) && /flexShrink: 1\b/.test(body)) {
      const inline = new RegExp(`styles\\.${name}, \\{ minWidth`).test(code);
      if (!/minWidth/.test(body) && !inline)
        errors.push(
          `${path.relative(ROOT, f)}: ${name} — flexGrow + flexShrink: 1 uchun minWidth kerak (Yoga qatorni ko'chirmaydi)`,
        );
    }
}
const flows = walk(path.join(ROOT, '.maestro')).filter((f) => f.endsWith('.yaml'));
for (const f of flows) {
  const y = fs.readFileSync(f, 'utf8');
  for (const [, id] of y.matchAll(/\bid:\s*["']?([\w-]+)["']?/g)) {
    const known =
      src.includes(`"${id}"`) ||
      src.includes(`'${id}'`) ||
      (id.startsWith('tab-') && src.includes('`tab-${'));
    if (!known) errors.push(`${path.relative(ROOT, f)}: testID "${id}" kodda yo'q`);
  }
  for (const [, sub] of y.matchAll(/runFlow:\s*(\S+\.yaml)/g))
    if (!fs.existsSync(path.resolve(path.dirname(f), sub)))
      errors.push(`${path.relative(ROOT, f)}: ${sub} yo'q`);
}
const profs = new Set(matrix.profiles.map((p) => p.id));
for (const id of [
  ...matrix.baselineProfiles,
  ...matrix.stateProfiles,
  ...matrix.variants.flatMap((v) => v.profiles),
])
  if (!profs.has(id)) errors.push(`devices.json: noma'lum profil ${id}`);

console.log(
  `Marshrutlar: ${routes.length}, audit holatlari: ${SCREENS.length}, Maestro oqimlari: ${flows.length}, profillar: ${matrix.profiles.length}`,
);
for (const e of errors) console.log('  ✗', e);
process.exitCode = errors.length ? 1 : 0;
