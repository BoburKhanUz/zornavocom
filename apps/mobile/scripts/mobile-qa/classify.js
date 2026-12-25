// Topilma darajasi: error — tuzatilishi shart (buyruq yiqiladi), info — ma'lumot (dizayn yoki simulyatsiya chekovi).
const INFO = {
  truncated: 'Uzun nom ellipsis bilan qisqaradi (dizayn)',
  'switch-web-size': "Brauzerdagi Switch 40x20; native Switch o'lchamini tizim belgilaydi",
};
const classify = () => (i) => ({
  ...i,
  level: INFO[i.t] && !i.d.startsWith('[btn]') ? 'info' : 'error',
});
module.exports = { classify };
