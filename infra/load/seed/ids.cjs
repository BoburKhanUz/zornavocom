// Deterministik ID'lar — seed.sql `zl_seed.uid(prefiks, n)` bilan bir xil formula (md5 → UUIDv4 ko'rinishi).
const { createHash } = require('node:crypto');

function uid(prefix, n) {
  const h = createHash('md5').update(`${prefix}${n}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

module.exports = { uid };
