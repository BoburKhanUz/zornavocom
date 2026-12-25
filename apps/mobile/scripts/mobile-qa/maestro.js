#!/usr/bin/env node
/**
 * Maestro E2E — HAQIQIY emulyator/simulyator/qurilmada: node scripts/mobile-qa/maestro.js <android|ios> [--profiles=a,b|current]
 * Ilova (demo/mock build) oldindan o'rnatilgan bo'lishi kerak. Muhit yo'q bo'lsa — BLOCKED va chiqish kodi 3 (PASS emas).
 */
const path = require('path'),
  fs = require('fs');
const { spawnSync } = require('child_process');
const { ROOT, OUT, matrix, args, list, writeJson } = require('./lib');
const platform = process.argv[2];
const APP_ID = process.env.MOBILE_QA_APP_ID || 'com.zornavo.app.preview';
const SDK = process.env.ANDROID_HOME;
const ADB =
  SDK && fs.existsSync(path.join(SDK, 'platform-tools/adb'))
    ? path.join(SDK, 'platform-tools/adb')
    : 'adb';
const sh = (cmd, a) => spawnSync(cmd, a, { encoding: 'utf8' });
const file = path.join(OUT, `maestro-${platform}.json`);

function blocked(reason) {
  writeJson(file, { platform, status: 'BLOCKED', reason, at: new Date().toISOString() });
  console.log(`BLOCKED (${platform}): ${reason}`);
  process.exit(3);
}
function precheck() {
  if (!['android', 'ios'].includes(platform)) {
    console.error('android yoki ios');
    process.exit(2);
  }
  if (platform === 'ios' && process.platform !== 'darwin')
    blocked(`iOS Simulator faqat macOS + Xcode'da ishlaydi (hozir: ${process.platform}).`);
  if (sh('maestro', ['--version']).status !== 0)
    blocked(
      'Maestro CLI topilmadi: https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli',
    );
  if (platform === 'android') {
    const r = sh(ADB, ['devices']);
    if (r.status !== 0) blocked('adb topilmadi (Android SDK platform-tools).');
    if (!/\tdevice\b/.test(r.stdout))
      blocked("Ulangan Android emulyator yoki qurilma yo'q (adb devices bo'sh).");
    if (!sh(ADB, ['shell', 'pm', 'path', APP_ID]).stdout.includes('package:'))
      blocked(`Ilova o'rnatilmagan: ${APP_ID}`);
  } else if (sh('xcrun', ['simctl', 'get_app_container', 'booted', APP_ID]).status !== 0)
    blocked(`Yoqilgan simulyatorda ${APP_ID} yo'q.`);
}
// Bosh sahifadagi uzluksiz animatsiya Maestro'ning "ekran tinchidi" kutishini 1-2 daqiqaga cho'zardi: tizim animatsiyasi
// o'chiriladi (ilova buni "Reduce motion" deb qabul qiladi).
const SCALES = ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'];
const animations = (v) =>
  SCALES.forEach((k) => sh(ADB, ['shell', 'settings', 'put', 'global', k, v]));
/** O'lchamni qo'yadi va emulyator tirikligini tekshiradi. */
function setProfile(p, fontScale = '1.0') {
  sh(ADB, ['shell', 'wm', 'size', p.avd.size]);
  sh(ADB, ['shell', 'wm', 'density', String(p.avd.density)]);
  sh(ADB, ['shell', 'settings', 'put', 'system', 'font_scale', fontScale]);
  sh('sleep', ['4']);
  if (sh(ADB, ['get-state']).stdout.trim() === 'device') return true;
  console.log(`Emulyator uzildi: ${p.id}`);
  return false;
}
const lost = (name) => ({
  profile: name,
  status: 'FAIL',
  tests: 0,
  failures: 0,
  reason: 'emulyator uzildi',
});
const reset = () => {
  for (const c of [
    ['wm', 'size', 'reset'],
    ['wm', 'density', 'reset'],
    ['settings', 'put', 'system', 'font_scale', '1.0'],
  ])
    sh(ADB, ['shell', ...c]);
};

function run(name, tags) {
  const dir = path.join(ROOT, 'screenshots/current', `maestro-${platform}`, name);
  fs.mkdirSync(dir, { recursive: true });
  const report = path.join(OUT, `junit-${platform}-${name}.xml`);
  const r = spawnSync(
    'maestro',
    [
      'test',
      '--format=JUNIT',
      `--output=${report}`,
      `--test-output-dir=${dir}`,
      '-e',
      `APP_ID=${APP_ID}`,
      '-e',
      `PROFILE=${name}`,
      ...(tags ? [`--include-tags=${tags}`] : []),
      path.join(ROOT, '.maestro'),
    ],
    { stdio: 'inherit' },
  );
  const xml = fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '';
  const tests = (xml.match(/<testcase /g) || []).length,
    failures = (xml.match(/<failure/g) || []).length;
  // Hech narsa ishlamagan bo'lsa ham "o'tdi" deb hisoblanmaydi.
  return {
    profile: name,
    status: r.status === 0 && tests > 0 ? 'PASS' : 'FAIL',
    tests,
    failures,
    screenshots: path.relative(ROOT, dir),
  };
}

precheck();
fs.mkdirSync(OUT, { recursive: true });
const results = [];
if (platform === 'ios' || args.profiles === 'current') results.push(run('current'));
else {
  const want = list(args.profiles);
  const android = matrix.profiles.filter((p) => p.avd && (want ? want.includes(p.id) : true));
  try {
    animations('0');
    // Planshet oxirida: katta ekran bufferi emulyatorni yiqitsa, telefon natijalari yo'qolmasin.
    for (const p of [...android].sort((a, b) => Number(!!a.tablet) - Number(!!b.tablet))) {
      const tags = p.id === 'android-412x915' ? null : 'layout';
      results.push(setProfile(p) ? run(p.id, tags) : lost(p.id));
      if (p.id === 'android-360x800' && (!want || want.includes('font150'))) {
        const name = `${p.id}-font150`;
        results.push(setProfile(p, '1.5') ? run(name, tags) : lost(name));
      }
    }
  } finally {
    animations('1');
    reset();
  }
}
const ok = results.length > 0 && results.every((r) => r.status === 'PASS');
writeJson(file, {
  platform,
  status: ok ? 'PASS' : 'FAIL',
  at: new Date().toISOString(),
  device:
    platform === 'android'
      ? sh(ADB, ['shell', 'getprop', 'ro.product.model']).stdout.trim()
      : 'iOS Simulator',
  results,
});
for (const r of results)
  console.log(`${r.status} ${r.profile}: ${r.tests} oqim, ${r.failures} xato`);
process.exit(ok ? 0 : 1);
