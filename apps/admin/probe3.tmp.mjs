import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
const st = JSON.parse(readFileSync(process.env.UI_E2E_STATE, 'utf8'));
const tot = JSON.parse(readFileSync(process.env.UI_E2E_STATE + '.totp.json', 'utf8'));
function totp(s, at) { const a='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let b=''; for (const c of s) b+=a.indexOf(c).toString(2).padStart(5,'0'); const k=Buffer.from(b.match(/.{8}/g).map((x)=>parseInt(x,2))); const ctr=Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(at/30000))); const h=createHmac('sha1',k).update(ctr).digest(); const o=h[h.length-1]&15; return String((((h[o]&127)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3])%1e6).padStart(6,'0'); }
const adm = st.admins.a;
let step = Math.floor(Date.now()/30000); while ((tot[adm.secret] ?? -1) >= step) { await new Promise(r=>setTimeout(r,2000)); step = Math.floor(Date.now()/30000); }
const b = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await p.goto('http://localhost:3105/login');
await p.locator('input[type=email]').fill(adm.email); await p.locator('input[type=password]').fill(adm.password); await p.locator('button[type=submit]').click();
await p.locator('input[autocomplete="one-time-code"]').fill(totp(adm.secret, step*30000+1));
await p.waitForURL((u) => !u.pathname.startsWith('/login'));
for (const path of process.argv.slice(2)) {
  await p.goto('http://localhost:3105' + path); await p.waitForLoadState('networkidle'); await p.waitForTimeout(500);
  const r = await p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).slice(-6).map((e) => `${e.tagName}.${String(e.className).slice(0, 90)} r=${Math.round(e.getBoundingClientRect().right)} :: ${(e.textContent || '').slice(0, 40)}`));
  console.log(path, r);
}
const fs = await import('node:fs'); fs.writeFileSync(process.env.UI_E2E_STATE + '.totp.json', JSON.stringify({ ...tot, [adm.secret]: step }));
await b.close();
