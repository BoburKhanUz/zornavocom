// Zornavo API yuk sinovi (k6). Profil: PROFILE=smoke|load|stress|spike|soak (standart: load).
//
//   k6 run -e PROFILE=load -e RATE=3000 -e BASE_URL=http://127.0.0.1:57461 infra/load/k6/zornavo.js
//
// Trafik aralashmasi (o'qishga og'ir): ANON_SHARE (standart 0.6) — anonim/ommaviy o'qishlar
// (home, track, album, artist, charts, playlist, search), qolgani — avtorizatsiyalangan tinglovchi
// (stream URL, POST /plays, like, pleylist, /me...). Tezlik — so'rov/soniya (constant/ramping arrival rate,
// ya'ni "ochiq model": server sekinlashsa ham yuk kamaymaydi).
//
// Maqsadlar (thresholds): xato < 0.5%, issiq o'qishlar p95 < 300 ms, stream URL p95 < 300 ms,
// yozish p95 < 500 ms, qidiruv p95 < 500 ms. Batafsil: docs/LOAD-TESTING.md.
import { textSummary } from './lib/summary.js';
import { anonymous, listener, ROUTE_NAMES } from './lib/flows.js';

const PROFILE = __ENV.PROFILE || 'load';
const RATE = Number(__ENV.RATE || 3000);
const ANON_SHARE = Number(__ENV.ANON_SHARE || 0.6);
const DURATION = __ENV.DURATION;
const VUS = Number(__ENV.VUS || 400);
const MAX_VUS = Number(__ENV.MAX_VUS || 3000);

function arrival(share, exec) {
  const rate = Math.max(1, Math.round(RATE * share));
  const vus = Math.max(5, Math.round(VUS * share));
  const maxVUs = Math.max(10, Math.round(MAX_VUS * share));
  switch (PROFILE) {
    case 'smoke':
      return {
        executor: 'constant-arrival-rate',
        exec,
        rate: Math.max(1, Math.round(20 * share)),
        timeUnit: '1s',
        duration: DURATION || '20s',
        preAllocatedVUs: 5,
        maxVUs: 20,
      };
    case 'stress':
      // Sinish nuqtasini topish: 0 → RATE*2 gacha bosqichma-bosqich.
      return {
        executor: 'ramping-arrival-rate',
        exec,
        startRate: Math.round(rate * 0.1),
        timeUnit: '1s',
        preAllocatedVUs: vus,
        maxVUs,
        stages: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((m) => ({
          target: Math.round(rate * m),
          duration: __ENV.STEP || '30s',
        })),
      };
    case 'spike':
      // Odatiy yuk → 3x sakrash (masalan, mashhur reliz e'loni) → qaytish.
      return {
        executor: 'ramping-arrival-rate',
        exec,
        startRate: Math.round(rate * 0.3),
        timeUnit: '1s',
        preAllocatedVUs: vus,
        maxVUs,
        stages: [
          { target: Math.round(rate * 0.3), duration: '30s' },
          { target: Math.round(rate * 1.0), duration: '10s' },
          { target: Math.round(rate * 1.0), duration: '40s' },
          { target: Math.round(rate * 0.3), duration: '10s' },
          { target: Math.round(rate * 0.3), duration: '30s' },
        ],
      };
    case 'soak':
      return {
        executor: 'constant-arrival-rate',
        exec,
        rate,
        timeUnit: '1s',
        duration: DURATION || '30m',
        preAllocatedVUs: vus,
        maxVUs,
      };
    case 'load':
    default:
      return {
        executor: 'constant-arrival-rate',
        exec,
        rate,
        timeUnit: '1s',
        duration: DURATION || '2m',
        preAllocatedVUs: vus,
        maxVUs,
      };
  }
}

const scenarios = {};
if (ANON_SHARE > 0) scenarios.anonymous = arrival(ANON_SHARE, 'anonymous');
if (ANON_SHARE < 1) scenarios.listener = arrival(1 - ANON_SHARE, 'listener');

const strict = PROFILE !== 'stress';
export const options = {
  scenarios,
  discardResponseBodies: true,
  // Spike/stress'da maqsadlar ma'lumot uchun (abortOnFail yo'q); load/soak — majburiy.
  thresholds: {
    http_req_failed: [{ threshold: 'rate<0.005', abortOnFail: false }],
    'http_req_duration{group:hot}': ['p(95)<300'],
    'http_req_duration{group:stream}': ['p(95)<300'],
    'http_req_duration{group:write}': ['p(95)<500'],
    'http_req_duration{group:search}': ['p(95)<500'],
    dropped_iterations: strict ? ['count<' + Math.max(10, Math.round(RATE * 0.01))] : [],
    // Yuk tashlash (LOAD_SHED_*): qabul qilingan (2xx/3xx) va rad etilgan (503 OVERLOADED, 429) so'rovlar alohida.
    'http_req_duration{expected_response:true}': ['max>=0'],
    'http_req_duration{status:503}': ['max>=0'],
    'http_reqs{status:503}': ['count>=0'],
    'http_reqs{status:429}': ['count>=0'],
    'http_reqs{status:0}': ['count>=0'],
    // Marshrut bo'yicha sub-metrikalar (faqat hisobot uchun; chegara amalda cheksiz).
    ...Object.fromEntries(ROUTE_NAMES.map((n) => [`http_req_duration{name:${n}}`, ['max>=0']])),
    ...Object.fromEntries(ROUTE_NAMES.map((n) => [`http_reqs{name:${n}}`, ['count>=0']])),
    ...Object.fromEntries(ROUTE_NAMES.map((n) => [`http_req_failed{name:${n}}`, ['rate>=0']])),
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export { anonymous, listener };

export function handleSummary(data) {
  const out = { stdout: textSummary(data) };
  if (__ENV.SUMMARY_JSON) out[__ENV.SUMMARY_JSON] = JSON.stringify(data, null, 1);
  return out;
}
