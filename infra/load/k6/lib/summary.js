// Ixcham hisobot: umumiy ko'rsatkichlar + marshrutlar jadvali (rps, p50/p95/p99, xato %).
const f = (v) => (v === undefined || v === null ? '-' : v.toFixed(1));

export function textSummary(data) {
  const m = data.metrics;
  const dur = data.state.testRunDurationMs / 1000;
  const lines = [];
  const reqs = m.http_reqs?.values;
  const d = m.http_req_duration?.values;
  lines.push(
    `\n=== Zornavo k6: ${dur.toFixed(0)}s, ${reqs?.count ?? 0} so'rov, ${f(reqs?.rate)} rps (o'rtacha)`,
  );
  lines.push(
    `http_req_duration: avg ${f(d?.avg)} p50 ${f(d?.med)} p95 ${f(d?.['p(95)'])} p99 ${f(d?.['p(99)'])} max ${f(d?.max)} ms`,
  );
  lines.push(
    `http_req_failed: ${((m.http_req_failed?.values.rate ?? 0) * 100).toFixed(3)}%   dropped_iterations: ${m.dropped_iterations?.values.count ?? 0}`,
  );
  for (const g of ['hot', 'stream', 'write', 'search']) {
    const x = m[`http_req_duration{group:${g}}`]?.values;
    if (x)
      lines.push(
        `  group ${g.padEnd(7)} p50 ${f(x.med)} p95 ${f(x['p(95)'])} p99 ${f(x['p(99)'])} ms`,
      );
  }
  const ok = m['http_req_duration{expected_response:true}']?.values;
  const shed = m['http_req_duration{status:503}']?.values;
  const n503 = m['http_reqs{status:503}']?.values.count ?? 0;
  const n429 = m['http_reqs{status:429}']?.values.count ?? 0;
  const n0 = m['http_reqs{status:0}']?.values.count ?? 0;
  if (ok)
    lines.push(
      `  qabul (2xx/3xx) p50 ${f(ok.med)} p95 ${f(ok['p(95)'])} p99 ${f(ok['p(99)'])} max ${f(ok.max)} ms`,
    );
  if (n503 || n429 || n0) {
    lines.push(
      `  rad: 503=${n503} (${((n503 / (reqs?.count || 1)) * 100).toFixed(1)}%) 429=${n429} timeout/0=${n0}` +
        (shed && n503
          ? `; 503 javob p50 ${f(shed.med)} p95 ${f(shed['p(95)'])} p99 ${f(shed['p(99)'])} ms`
          : ''),
    );
  }
  lines.push('');
  lines.push(
    `${'marshrut'.padEnd(34)} ${'rps'.padStart(7)} ${'p50'.padStart(7)} ${'p95'.padStart(7)} ${'p99'.padStart(7)} ${'xato%'.padStart(7)}`,
  );
  const rows = Object.keys(m)
    .filter((k) => k.startsWith('http_reqs{name:'))
    .map((k) => k.slice('http_reqs{name:'.length, -1))
    .map((n) => ({
      n,
      c: m[`http_reqs{name:${n}}`].values,
      d: m[`http_req_duration{name:${n}}`]?.values,
      e: m[`http_req_failed{name:${n}}`]?.values,
    }))
    .filter((r) => r.c.count > 0)
    .sort((a, b) => b.c.count - a.c.count);
  for (const r of rows) {
    lines.push(
      `${r.n.padEnd(34)} ${f(r.c.rate).padStart(7)} ${f(r.d?.med).padStart(7)} ${f(r.d?.['p(95)']).padStart(7)} ${f(r.d?.['p(99)']).padStart(7)} ${((r.e?.rate ?? 0) * 100).toFixed(2).padStart(7)}`,
    );
  }
  lines.push('');
  lines.push('thresholds:');
  for (const [k, v] of Object.entries(m)) {
    if (!v.thresholds || k.includes('{name:')) continue;
    for (const [t, r] of Object.entries(v.thresholds))
      if (!/>=0$/.test(t)) lines.push(`  ${r.ok ? 'OK  ' : 'FAIL'} ${k} ${t}`);
  }
  return lines.join('\n') + '\n';
}
