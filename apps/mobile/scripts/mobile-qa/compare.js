#!/usr/bin/env node
/**
 * Vizual regressiya: screenshots/current ↔ screenshots/baseline (tasdiqlangan). Farq → screenshots/diff va chiqish kodi 1.
 * Baseline HECH QACHON avtomatik yangilanmaydi. Farqni ko'zdan kechirib, ataylab tasdiqlash:
 *   node scripts/mobile-qa/compare.js --approve=<nom,nom|all> --reason="nega o'zgardi"
 */
const fs = require('fs'),
  path = require('path');
const { PNG } = require('pngjs');
const { ROOT, OUT, matrix, args, list, writeJson, readJson } = require('./lib');
const { SCREENS } = require('./screens');

const dir = (d) => path.join(ROOT, 'screenshots', d);
const MAX_RATIO = 0.002; // piksellarning 0.2% idan ko'pi o'zgarsa — farq
const read = (d, n) => PNG.sync.read(fs.readFileSync(path.join(dir(d), `${n}.png`)));

/** Doimiy harakatdagi ekranlar (sanoq, indikator) solishtirilmaydi — sababi bilan. */
const UNSTABLE = {
  'presale-return': 'aylanuvchi indikator',
  otp: "qayta yuborish sanog'i",
  presale: "premyera sanog'i",
};
const expected = () =>
  matrix.baselineProfiles.flatMap((p) =>
    SCREENS.filter((s) => !UNSTABLE[s.id]).map((s) => `${p}__${s.id}`),
  );

function approve(names, reason) {
  if (typeof reason !== 'string' || reason.trim().length < 5)
    throw new Error('--reason="..." majburiy: baseline nega o\'zgardi?');
  const log = readJson(path.join(dir('baseline'), 'approvals.json')) || [];
  const done = names.filter((n) => fs.existsSync(path.join(dir('current'), `${n}.png`)));
  for (const n of done)
    fs.copyFileSync(path.join(dir('current'), `${n}.png`), path.join(dir('baseline'), `${n}.png`));
  log.push({
    at: new Date().toISOString().slice(0, 10),
    reason: reason.trim(),
    count: done.length,
    names: done.length > 20 ? 'all' : done,
  });
  writeJson(path.join(dir('baseline'), 'approvals.json'), log);
  console.log(`Tasdiqlandi: ${done.length} ta baseline. Suratlarni commit qiling.`);
}

async function main() {
  if (args.approve) {
    // `true` (qiymatsiz) — hammasi emas: aniq nom yoki `all` yozilishi kerak.
    if (args.approve === true) throw new Error('--approve=all yoki --approve=<nom,nom>');
    return approve(args.approve === 'all' ? expected() : list(args.approve), args.reason);
  }
  const { default: pixelmatch } = await import('pixelmatch');
  for (const f of fs.readdirSync(dir('diff')))
    if (f.endsWith('.png')) fs.rmSync(path.join(dir('diff'), f));
  const only = list(args.screens);
  const res = [];
  for (const n of expected().filter((x) => !only || only.some((s) => x.endsWith(`__${s}`)))) {
    const has = (d) => fs.existsSync(path.join(dir(d), `${n}.png`));
    if (!has('current')) {
      res.push({ name: n, status: 'not-captured' });
      continue;
    }
    if (!has('baseline')) {
      res.push({ name: n, status: 'no-baseline' });
      continue;
    }
    const a = read('baseline', n),
      b = read('current', n);
    if (a.width !== b.width || a.height !== b.height) {
      res.push({ name: n, status: 'changed', ratio: 1, note: "o'lcham boshqa" });
      continue;
    }
    const diff = new PNG({ width: a.width, height: a.height });
    const ratio =
      pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.12 }) /
      (a.width * a.height);
    if (ratio > MAX_RATIO)
      fs.writeFileSync(path.join(dir('diff'), `${n}.png`), PNG.sync.write(diff));
    res.push({
      name: n,
      status: ratio > MAX_RATIO ? 'changed' : 'same',
      ratio: Number(ratio.toFixed(5)),
    });
  }
  const by = (s) => res.filter((r) => r.status === s);
  writeJson(path.join(OUT, 'compare.json'), {
    at: new Date().toISOString(),
    same: by('same').length,
    changed: by('changed'),
    noBaseline: by('no-baseline').map((r) => r.name),
    notCaptured: by('not-captured').map((r) => r.name),
    excluded: UNSTABLE,
  });
  console.log(
    `Baseline bilan bir xil: ${by('same').length}, o'zgargan: ${by('changed').length}, baseline yo'q: ${by('no-baseline').length}, surat yo'q: ${by('not-captured').length}`,
  );
  for (const r of by('changed'))
    console.log(`  ✗ ${r.name}: ${(r.ratio * 100).toFixed(2)}% → screenshots/diff/${r.name}.png`);
  process.exitCode = res.length && by('same').length === res.length ? 0 : 1;
}
main().catch((e) => {
  console.error(String(e.message || e));
  process.exit(2);
});
