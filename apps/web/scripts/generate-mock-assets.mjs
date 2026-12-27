// Mock rejimi uchun muqova va avatar SVG fayllarini yaratadi (public/covers).
// Manba: design/sado-template/data.js dagi gradientlar.
// Ishga tushirish: node scripts/generate-mock-assets.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '../../../design/sado-template/data.js'), 'utf8');
const data = new Function(`${src}; return { ALBUMS, ARTISTS, COLLECTIONS, MY_PLAYLISTS };`)();
const out = join(here, '../public/covers');
mkdirSync(out, { recursive: true });

const colorsOf = (g) => g.match(/#[0-9a-fA-F]{6}/g) ?? ['#27272a', '#09090b'];

function cover(id, gradient, variant) {
  const [a, b] = colorsOf(gradient);
  const cx = 380 + ((variant * 47) % 160);
  const cy = 420 + ((variant * 31) % 120);
  const rings = Array.from(
    { length: 7 },
    (_, i) =>
      `<circle cx="${cx}" cy="${cy}" r="${60 + i * 42}" fill="none" stroke="#fff" stroke-opacity="${(0.1 - i * 0.012).toFixed(3)}" stroke-width="${i % 2 ? 1.5 : 3}"/>`,
  ).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
<radialGradient id="h" cx="0.2" cy="0.15" r="0.7"><stop offset="0" stop-color="#fff" stop-opacity="0.28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
</defs>
<rect width="600" height="600" fill="url(#g)"/>
<rect width="600" height="600" fill="url(#h)"/>
${rings}
<circle cx="${cx}" cy="${cy}" r="18" fill="#000" fill-opacity="0.35"/>
</svg>`;
}

function avatar(gradient, initials) {
  const [a, b] = colorsOf(gradient);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
<radialGradient id="h" cx="0.3" cy="0.2" r="0.8"><stop offset="0" stop-color="#fff" stop-opacity="0.3"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
</defs>
<rect width="600" height="600" fill="url(#g)"/>
<rect width="600" height="600" fill="url(#h)"/>
<text x="300" y="300" dy="0.35em" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-weight="800" font-size="230" fill="#fff" fill-opacity="0.9">${initials}</text>
</svg>`;
}

for (const al of data.ALBUMS)
  writeFileSync(join(out, `album-${al.id}.svg`), cover(al.id, al.cover, al.id));
for (const c of data.COLLECTIONS)
  writeFileSync(join(out, `collection-${c.id}.svg`), cover(c.id, c.color, c.id + 3));
for (const p of data.MY_PLAYLISTS)
  writeFileSync(join(out, `playlist-${p.id}.svg`), cover(p.id, p.color, p.id + 7));
for (const ar of data.ARTISTS)
  writeFileSync(join(out, `artist-${ar.id}.svg`), avatar(ar.color, ar.avatar));
console.log('ok');
