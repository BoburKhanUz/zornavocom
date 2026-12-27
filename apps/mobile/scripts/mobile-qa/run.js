#!/usr/bin/env node
/** `npm run mobile:qa [-- --full]`: konfiguratsiya → tsc + eslint + testlar (parallel) → suratlar + audit → baseline → Maestro → hisobot. */
const path = require('path'),
  fs = require('fs');
const { spawn } = require('child_process');
const { ROOT, OUT, args, readJson, writeJson } = require('./lib');
const step = (name, cmd, a) =>
  new Promise((ok) => {
    const t = Date.now();
    let out = '';
    const p = spawn(cmd, a, { cwd: ROOT });
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('error', (e) => (out += e.message));
    p.on('close', (code) => {
      const status = code === 0 ? 'PASS' : code === 3 ? 'BLOCKED' : 'FAIL';
      const sec = Math.round((Date.now() - t) / 1000);
      console.log(`${status.padEnd(8)}${name} (${sec} s)`);
      if (status !== 'PASS')
        console.log(
          out
            .trim()
            .split('\n')
            .slice(-25)
            .map((l) => `    ${l}`)
            .join('\n'),
        );
      ok({ name, status, sec, summary: out.trim().split('\n').filter(Boolean).slice(-6) });
    });
  });
const js = (n) => path.join(__dirname, n);
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const steps = await Promise.all([
    step('Konfiguratsiya va qamrov', 'node', [js('check.js')]),
    step('TypeScript', 'npx', ['tsc', '--noEmit']),
    step('ESLint', 'npx', ['eslint', '.', '--max-warnings', '0']),
    step('Komponent testlari', 'npx', ['jest', '--ci']),
  ]);
  steps.push(
    await step(
      `Brauzer auditi (simulyatsiya, ${args.full ? "to'liq matritsa" : 'asosiy profillar'})`,
      'node',
      [js('capture.js'), args.full ? '--full' : '--variants=no'],
    ),
  );
  steps.push(await step('Vizual taqqoslash', 'node', [js('compare.js')]));
  steps.push(await step('Android (Maestro)', 'node', [js('maestro.js'), 'android']));
  steps.push(await step('iOS (Maestro)', 'node', [js('maestro.js'), 'ios']));
  const cap = readJson(path.join(OUT, 'capture.json')),
    cmp = readJson(path.join(OUT, 'compare.json'));
  const overall = steps.some((s) => s.status === 'FAIL')
    ? 'FAIL'
    : steps.some((s) => s.status === 'BLOCKED')
      ? "PASS (qisman: ba'zi platformalar BLOCKED)"
      : 'PASS';
  const md = [
    `# Mobil QA hisoboti — ${new Date().toISOString().slice(0, 16)}Z`,
    '',
    `**Umumiy: ${overall}**`,
    '',
    '| Bosqich | Holat | Vaqt |',
    '|---|---|---|',
    ...steps.map((s) => `| ${s.name} | ${s.status} | ${s.sec} s |`),
    '',
    cap
      ? `Brauzer suratlari: ${cap.shots}, xatolar: ${cap.errors} — bu simulyatsiya, haqiqiy qurilma emas.`
      : '',
    cmp
      ? `Baseline: bir xil ${cmp.same}, o'zgargan ${cmp.changed.length}, yo'q ${cmp.noBaseline.length}.`
      : '',
    ...steps
      .filter((s) => s.status !== 'PASS')
      .map((s) => `\n## ${s.status}: ${s.name}\n\n\`\`\`\n${s.summary.join('\n')}\n\`\`\``),
  ].join('\n');
  fs.writeFileSync(path.join(OUT, 'report.md'), md + '\n');
  writeJson(path.join(OUT, 'report.json'), { overall, steps });
  console.log(`\nUmumiy: ${overall}\nHisobot: apps/mobile/.mobile-qa/report.md`);
  process.exitCode = overall === 'FAIL' ? 1 : 0;
}
main();
