/**
 * Mock muqovalar: SADO shablonidagi gradientlardan yasalgan SVG data-URI'lar.
 * Tashqi tarmoqsiz ishlaydi va expo-image (iOS/Android/web) SVG'ni ko'rsata oladi.
 */
export function gradientCover(from: string, to: string, label = ''): string {
  const text = label
    ? `<text x='24' y='276' font-family='Inter,Arial' font-weight='800' font-size='30' fill='rgba(255,255,255,0.92)'>${escapeXml(label)}</text>`
    : '';
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300' viewBox='0 0 300 300'>` +
    `<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>` +
    `<stop offset='0' stop-color='${from}'/><stop offset='1' stop-color='${to}'/></linearGradient>` +
    `<radialGradient id='r' cx='0.75' cy='0.25' r='0.7'><stop offset='0' stop-color='rgba(255,255,255,0.18)'/><stop offset='1' stop-color='rgba(255,255,255,0)'/></radialGradient></defs>` +
    `<rect width='300' height='300' fill='url(#g)'/><rect width='300' height='300' fill='url(#r)'/>` +
    `<circle cx='150' cy='130' r='62' fill='none' stroke='rgba(255,255,255,0.14)' stroke-width='18'/>` +
    `<circle cx='150' cy='130' r='12' fill='rgba(255,255,255,0.22)'/>` +
    text +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function escapeXml(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
}
