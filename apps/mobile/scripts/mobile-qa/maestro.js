#!/usr/bin/env node
/**
 * Maestro E2E — HAQIQIY emulyator/simulyator/qurilmada: node scripts/mobile-qa/maestro.js <android|ios> [--profiles=a,b|current]
 * Ilova (demo/mock build) oldindan o'rnatilgan bo'lishi kerak. Muhit yo'q bo'lsa — BLOCKED va chiqish kodi 3 (PASS emas).
 */
const path = require('path'),
  fs = require('fs');
const { spawn, spawnSync } = require('child_process');
const { ROOT, OUT, matrix, args, list, writeJson } = require('./lib');
const platform = process.argv[2];
const APP_ID = process.env.MOBILE_QA_APP_ID || 'com.zornavo.app.preview';
const SDK = process.env.ANDROID_HOME;
const ADB =
  SDK && fs.existsSync(path.join(SDK, 'platform-tools/adb'))
    ? path.join(SDK, 'platform-tools/adb')
    : 'adb';
// Vaqt chegarasi: emulyator yiqilsa adb (`wait-for-device`) cheksiz kutib, ishni soatlab ushlab turardi.
const sh = (cmd, a, timeout = 90_000) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8', timeout });
  return { ...r, stdout: r.stdout || '' };
};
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
const alive = () => sh(ADB, ['get-state']).stdout.trim() === 'device';
/**
 * Yiqilgan emulyatorni qayta yoqadi (CI `MOBILE_QA_AVD` bilan beradi; ilova qurilma xotirasida o'rnatilgan holicha qoladi).
 */
function revive() {
  if (alive()) return true;
  if (!process.env.MOBILE_QA_AVD || !SDK) return false;
  console.log('Emulyator yiqildi — qayta yoqilyapti');
  return boot();
}
/** Emulyator hozir qaysi ekran o'lchamida yoqilgan: null — AVD'ning o'zi (telefon), aks holda planshet ("768x1024"). */
let nativeSize = null;
/**
 * Emulyatorni `nativeSize` o'lchamida noldan yoqadi. Planshet uchun kerak: ishlab turgan telefon ekranini `wm size` bilan
 * planshetga o'zgartirish dasturiy grafikali emulyatorni jim o'chirib qo'yadi (ilovaga bog'liq emas).
 */
function boot() {
  // Yordamchi jarayonlar ham o'ldiriladi va AVD qulflari olinadi: aks holda "Running multiple emulators with the same AVD".
  sh('pkill', ['-9', '-f', 'qemu-system']);
  sh('pkill', ['-9', '-f', path.join(SDK, 'emulator') + '/']);
  sh('sleep', ['3']);
  if (process.env.ANDROID_AVD_HOME)
    for (const f of ['multiinstance.lock', 'hardware-qemu.ini.lock'])
      fs.rmSync(path.join(process.env.ANDROID_AVD_HOME, `${process.env.MOBILE_QA_AVD}.avd`, f), {
        recursive: true,
        force: true,
      });
  const log = fs.openSync(path.join(OUT, 'emulator-restart.log'), 'a');
  spawn(
    path.join(SDK, 'emulator/emulator'),
    // prettier-ignore
    ['-avd', process.env.MOBILE_QA_AVD, '-no-window', '-no-audio', '-no-boot-anim', '-gpu', 'swiftshader_indirect', '-no-snapshot', ...(nativeSize ? ['-skin', nativeSize] : [])],
    { detached: true, stdio: ['ignore', log, log] },
  ).unref();
  for (let i = 0; i < 60; i++) {
    sh('sleep', ['5']);
    if (sh(ADB, ['shell', 'getprop', 'sys.boot_completed'], 10_000).stdout.trim() !== '1') continue;
    sh('sleep', ['10']);
    animations('0');
    return true;
  }
  return false;
}
/** Kerak bo'lsa emulyatorni boshqa asl o'lchamda qayta yoqadi (faqat CI: `MOBILE_QA_AVD`). */
function switchNativeSize(size) {
  if (size === nativeSize || !process.env.MOBILE_QA_AVD || !SDK) return true;
  // Oldingi `wm size/density` foydalanuvchi ma'lumotida saqlanadi — yangi ekranga ta'sir qilmasin.
  sh(ADB, ['shell', 'wm', 'size', 'reset']);
  sh(ADB, ['shell', 'wm', 'density', 'reset']);
  sh(ADB, ['shell', 'sync']);
  sh('sleep', ['3']);
  nativeSize = size;
  console.log(`Emulyator ${size ?? 'telefon'} ekranida yoqilyapti`);
  return boot();
}
/** O'lchamni qo'yadi va emulyator tirikligini tekshiradi. */
function setProfile(p, fontScale = '1.0') {
  if (!switchNativeSize(p.tablet ? p.avd.size : null)) return false;
  sh(ADB, ['shell', 'wm', 'size', nativeSize ? 'reset' : p.avd.size]);
  sh(ADB, ['shell', 'wm', 'density', String(p.avd.density)]);
  sh(ADB, ['shell', 'settings', 'put', 'system', 'font_scale', fontScale]);
  sh('sleep', ['4']);
  if (alive()) return true;
  console.log(`Emulyator uzildi: ${p.id}`);
  return false;
}
/**
 * Tizim tili (faqat emulyator: `adb root` kerak): til qo'yiladi, Android qayta ishga tushadi. Ilova tilni qurilmadan oladi.
 * Qaytaradi: null — tayyor, aks holda sababi.
 */
function setLocale(tag) {
  sh(ADB, ['root']);
  sh('sleep', ['3']);
  sh(ADB, ['wait-for-device']);
  if (sh(ADB, ['shell', 'id', '-u']).stdout.trim() !== '0')
    return "tilni almashtirish uchun root yo'q";
  // `system_locales` sozlamasi `persist.sys.locale` dan ustun. Android uni diskka kechikib yozadi: kutmasdan to'xtatilsa
  // eski til qaytadi.
  sh(ADB, ['shell', 'settings', 'put', 'system', 'system_locales', tag]);
  sh(ADB, ['shell', 'setprop', 'persist.sys.locale', tag]);
  sh('sleep', ['6']);
  sh(ADB, ['shell', 'setprop', 'sys.boot_completed', '0']);
  sh(ADB, ['shell', 'stop']);
  sh('sleep', ['3']);
  sh(ADB, ['shell', 'start']);
  for (let i = 0; i < 60; i++) {
    sh('sleep', ['3']);
    if (sh(ADB, ['shell', 'getprop', 'sys.boot_completed']).stdout.trim() !== '1') continue;
    sh('sleep', ['10']);
    const conf = sh(ADB, ['shell', 'am', 'get-config']).stdout;
    return new RegExp(`config: .*${tag.split('-')[0]}`).test(conf)
      ? null
      : `til o'zgarmadi: ${conf.slice(0, 60)} | ${sh(ADB, [
          'shell',
          'getprop persist.sys.locale; settings get system system_locales',
        ]).stdout.replace(/\s+/g, ' ')}`;
  }
  return 'Android qayta ishga tushmadi';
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
  fs.rmSync(report, { force: true });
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
    { stdio: 'inherit', timeout: 15 * 60_000 },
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

/** Profilni ishga tushiradi. Emulyator yiqilgan bo'lsa (sinov xatosi emas) — qayta yoqib, bir marta takrorlaydi. */
function runProfile(p, name, tags, fontScale) {
  for (let attempt = 0; ; attempt++) {
    const r = setProfile(p, fontScale) ? run(name, tags) : lost(name);
    if (r.status === 'PASS' || attempt > 0 || alive() || !revive()) return r;
  }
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
    // Planshet oxirida: u uchun emulyator boshqa ekran o'lchamida qayta yoqiladi.
    for (const p of [...android].sort((a, b) => Number(!!a.tablet) - Number(!!b.tablet))) {
      const tags = p.id === 'android-412x915' ? null : 'layout';
      results.push(runProfile(p, p.id, tags));
      if (p.id === 'android-360x800' && (!want || want.includes('font150'))) {
        const name = `${p.id}-font150`;
        results.push(runProfile(p, name, tags, '1.5'));
      }
    }
    // Asosiy til (uz) va uzun matnli til (ru): eng kichik telefonda, haqiqiy Android matn chizishi bilan.
    const small = android.find((p) => p.id === 'android-320x640');
    if (small && !want)
      for (const tag of ['uz-Latn-UZ', 'ru-RU']) {
        const name = `${small.id}-${tag.split('-')[0]}`;
        const why = switchNativeSize(null) && revive() ? setLocale(tag) : 'emulyator uzildi';
        animations('0');
        if (why) results.push({ ...lost(name), reason: why });
        else results.push(setProfile(small) ? run(name, null) : lost(name));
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
