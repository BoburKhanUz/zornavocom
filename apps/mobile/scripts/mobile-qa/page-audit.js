// Sahifa ichida (brauzer kontekstida) ishlaydigan avtomatik tekshiruvlar.
function pageAudit(opts) {
  const vw = innerWidth,
    vh = innerHeight;
  const issues = [];
  const hidMemo = new Map();
  const hiddenChain = (el) => {
    if (!el || el === document.documentElement) return false;
    if (hidMemo.has(el)) return hidMemo.get(el);
    const ps = getComputedStyle(el);
    const h =
      ps.display === 'none' ||
      ps.visibility === 'hidden' ||
      Number(ps.opacity) === 0 ||
      el.getAttribute('aria-hidden') === 'true' ||
      hiddenChain(el.parentElement);
    hidMemo.set(el, h);
    return h;
  };
  const vis = (el) => {
    if (hiddenChain(el)) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const name = (el) =>
    (
      el.getAttribute('aria-label') ||
      el.getAttribute('data-testid') ||
      el.textContent ||
      el.tagName
    )
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 50);
  const s_text = (el) =>
    el.matches('[role],button,a,input,textarea') || /[\p{L}\p{N}]/u.test(el.textContent);
  // Yopiq (ekrandan tashqari, transform bilan surilgan) to'liq pleyer va varaqlar qatlamlarini e'tiborsiz qoldirish
  const offMemo = new Map();
  const offscreenLayer = (el) => {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (offMemo.has(el)) return offMemo.get(el);
    const r = el.getBoundingClientRect();
    const o =
      r.top >= vh - 1 ||
      r.bottom <= 1 ||
      el.getAttribute('aria-hidden') === 'true' ||
      offscreenLayer(el.parentElement);
    offMemo.set(el, o);
    return o;
  };
  // ko'rinadigan gorizontal oraliq: barcha kesuvchi (overflow-x != visible) ota-onalar kesishmasi
  const visX = (el) => {
    const r = el.getBoundingClientRect();
    let L = r.left,
      R = r.right;
    let p = el.parentElement;
    while (p && p !== document.documentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX !== 'visible') {
        const pr = p.getBoundingClientRect();
        L = Math.max(L, pr.left);
        R = Math.min(R, pr.right);
      }
      p = p.parentElement;
    }
    return [L, R];
  };
  // 1) hujjat darajasida gorizontal toshish
  const de = document.documentElement;
  if (
    de.scrollWidth > de.clientWidth + 1 ||
    document.body.scrollWidth > document.body.clientWidth + 1
  )
    issues.push({ t: 'doc-hscroll', d: `${de.scrollWidth}>${de.clientWidth}` });
  // 2) vertikal scroll konteynerlari gorizontal toshishi (gorizontal karusel emas)
  for (const el of document.querySelectorAll('div')) {
    const s = getComputedStyle(el);
    if (
      (s.overflowY === 'auto' || s.overflowY === 'scroll') &&
      s.overflowX !== 'hidden' &&
      el.scrollWidth > el.clientWidth + 2 &&
      el.clientHeight > 100 &&
      vis(el) &&
      !offscreenLayer(el)
    ) {
      issues.push({
        t: 'container-hoverflow',
        d: `${name(el).slice(0, 30)} ${el.scrollWidth}>${el.clientWidth}`,
      });
    }
  }
  // 3) viewport tashqarisidagi elementlar (gorizontal), kesuvchi ota-ona bo'lmasa
  const outside = new Set();
  for (const el of document.querySelectorAll(
    '[role=button],[role=link],[role=tab],[role=switch],button,a,input,textarea,[dir=auto]',
  )) {
    if (!vis(el) || offscreenLayer(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 || r.left < -1) {
      const [L, R] = visX(el);
      if (R <= vw + 1 && L >= -1) continue;
      outside.add(`${name(el)}@${Math.round(r.left)}..${Math.round(r.right)}`);
    }
  }
  for (const o of [...outside].slice(0, 8)) issues.push({ t: 'outside-viewport', d: o });
  // 3b) kesuvchi ota-ona ichida yo'qolib qolgan tugma/matn: gorizontal aylantiriladigan karusel bo'lmasa — unga yetib bo'lmaydi
  for (const el of document.querySelectorAll(
    '[role=button],[role=link],[role=tab],[role=switch],button,a,input,textarea,[dir=auto]',
  )) {
    if (!vis(el) || offscreenLayer(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.top > vh || r.bottom < 0) continue;
    const [L, R] = visX(el);
    if (Math.max(0, L - r.left) + Math.max(0, r.right - R) < 3) continue;
    let p = el.parentElement,
      scroller = false;
    while (p) {
      const s = getComputedStyle(p);
      if (
        (s.overflowX === 'auto' || s.overflowX === 'scroll') &&
        s.overflowY !== 'auto' &&
        s.overflowY !== 'scroll' &&
        p.scrollWidth > p.clientWidth + 2
      ) {
        scroller = true;
        break;
      }
      p = p.parentElement;
    }
    if (!scroller && !el.closest('[data-qa-marquee]') && s_text(el))
      issues.push({ t: 'cut-off', d: `${name(el)} ${Math.round(r.left)}..${Math.round(r.right)}` });
  }
  // 4) bosish maydonlari
  const targets = [
    ...document.querySelectorAll(
      '[role=button],[role=link],[role=tab],[role=switch],[role=checkbox],[role=radio],button,a[href],input,textarea',
    ),
  ]
    .filter((el) => vis(el) && !offscreenLayer(el) && !el.closest('[aria-disabled=true]'))
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    })
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return !(r.width >= vw - 2 && r.height >= vh - 2);
    })
    .filter((el) => {
      let p = el;
      while (p) {
        if (getComputedStyle(p).pointerEvents === 'none') return false;
        p = p.parentElement;
      }
      return true;
    })
    .filter((el) => {
      const r = el.getBoundingClientRect();
      const x = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)),
        y = Math.min(vh - 1, Math.max(0, r.top + r.height / 2));
      const h = document.elementFromPoint(x, y);
      return h && (el.contains(h) || h.contains(el));
    });
  const small = [];
  for (const el of targets) {
    const r = el.getBoundingClientRect();
    if (el.matches('input,textarea') && el.closest('[data-hitslop]')) continue;
    // hitSlop (native'da ishlaydi, web'da yo'q) — PressableScale `data-hitslop` orqali beradi.
    const [st, sr, sb, sl] = (el.dataset.hitslop || '0,0,0,0').split(',').map(Number);
    const w = r.width + sl + sr,
      h = r.height + st + sb;
    if (w < 43.5 || h < 43.5) {
      const t = el.getAttribute('role') === 'switch' ? 'switch-web-size' : 'tap<44';
      small.push({ t, d: `${name(el)} ${Math.round(w)}x${Math.round(h)}` });
    }
  }
  for (const s of [...new Map(small.map((x) => [x.d, x])).values()].slice(0, 12)) issues.push(s);
  // Scroll konteyner ichidagi element — aylantirib yetiladi (faqat qotgan elementlar xavfsiz hududga kirmasligi kerak)
  const inScroll = (el) => {
    let p = el.parentElement;
    while (p && p !== document.body) {
      const s = getComputedStyle(p);
      if (
        (s.overflowY === 'auto' || s.overflowY === 'scroll') &&
        p.scrollHeight > p.clientHeight + 2
      )
        return true;
      p = p.parentElement;
    }
    return false;
  };
  // 5) bir-birini qoplagan bosish maydonlari (ichma-ich emas)
  // Aylantirilganda sarlavha ostiga kirgan qism ko'rinmaydi — faqat ko'rinadigan qism solishtiriladi.
  const clipY = (el) => {
    const r = el.getBoundingClientRect();
    let top = r.top,
      bottom = r.bottom;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflowY === 'visible') continue;
      const pr = p.getBoundingClientRect();
      top = Math.max(top, pr.top);
      bottom = Math.min(bottom, pr.bottom);
    }
    return { left: r.left, right: r.right, top, bottom };
  };
  const ov = [];
  for (let i = 0; i < targets.length; i++)
    for (let j = i + 1; j < targets.length; j++) {
      const a = targets[i],
        b = targets[j];
      if (a.contains(b) || b.contains(a)) continue;
      // Maydon ichidagi tugma (parolni ko'rsatish, tozalash) — ataylab ustma-ust, matn uchun paddingRight bor.
      if (a.matches('input,textarea') || b.matches('input,textarea')) continue;
      // Aylantirilganda qotgan sarlavha/panel kontent ustida turadi — faqat bittasi scroll ichida bo'lsa xato emas.
      if (opts.scrolled && inScroll(a) !== inScroll(b)) continue;
      const ra = clipY(a),
        rb = clipY(b);
      // Butunlay bosiladigan karta ichidagi tugma (premyera bloki): kichigi kattasining ichida — ataylab.
      const inside = (x, y) =>
        x.left >= y.left - 1 &&
        x.right <= y.right + 1 &&
        x.top >= y.top - 1 &&
        x.bottom <= y.bottom + 1 &&
        y.right - y.left > (x.right - x.left) * 1.5;
      if (inside(ra, rb) || inside(rb, ra)) continue;
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left),
        h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (w > 4 && h > 4) {
        // qaysi biri ustida? markazdagi element
        ov.push(`${name(a)} ⟂ ${name(b)} (${Math.round(w)}x${Math.round(h)})`);
      }
    }
  for (const o of ov.slice(0, 8)) issues.push({ t: 'overlap', d: o });
  // 6) kesilgan matn (ellipsis/line-clamp) — tugmalar ichida bo'lsa muammo
  const trunc = [];
  for (const el of document.querySelectorAll('[dir=auto]')) {
    if (!vis(el) || offscreenLayer(el)) continue;
    const s = getComputedStyle(el);
    const clamped =
      s.textOverflow === 'ellipsis' || (s.webkitLineClamp !== 'none' && s.webkitLineClamp !== '');
    if (!clamped) continue;
    if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2) {
      const inBtn = el.closest('[role=button],[role=tab],button');
      const whole = inBtn && inBtn.textContent.trim() === el.textContent.trim();
      trunc.push(`${whole ? '[btn] ' : ''}${el.textContent.trim().slice(0, 40)}`);
    }
  }
  for (const s of trunc.slice(0, 10)) issues.push({ t: 'truncated', d: s });
  // 7) xavfsiz hudud: matn/tugma status bar ostida yoki home indicator ostida
  const ins = opts.insets;
  const unsafe = [];
  for (const el of targets) {
    const r = el.getBoundingClientRect();
    if (inScroll(el) && (r.top < (ins.top || 0) - 1 || r.bottom > vh - (ins.bottom || 0) + 1))
      continue;
    if (r.top < (ins.top || 0) - 1 && r.bottom > 0 && !el.closest('[data-allow-under-status]'))
      unsafe.push(`top:${name(el)}@${Math.round(r.top)}`);
    if (r.bottom > vh - (ins.bottom || 0) + 1 && r.top < vh)
      unsafe.push(`bottom:${name(el)}@${Math.round(r.bottom)}`);
    const [L, R] = visX(el);
    if (L < (ins.left || 0) - 1 && R > 0 && R - L > 8)
      unsafe.push(`left:${name(el)}@${Math.round(r.left)}`);
    if (R > vw - (ins.right || 0) + 1 && L < vw && R - L > 8)
      unsafe.push(`right:${name(el)}@${Math.round(r.right)}`);
  }
  for (const u of [...new Set(unsafe)].slice(0, 8)) issues.push({ t: 'unsafe-area', d: u });
  // 7b) yozuvi o'z tugmasi chegarasidan chiqib ketgan
  for (const el of targets) {
    if (el.matches('input,textarea')) continue;
    const r = el.getBoundingClientRect();
    for (const x of el.querySelectorAll('[dir=auto]')) {
      const tr = x.getBoundingClientRect();
      if (
        vis(x) &&
        tr.width > 0 &&
        (tr.right > r.right + 2 || tr.left < r.left - 2) &&
        /[\p{L}\p{N}]/u.test(x.textContent)
      ) {
        issues.push({
          t: 'text-outside-button',
          d: `${name(x)} ${Math.round(tr.right - r.right)}px`,
        });
        break;
      }
    }
  }
  // 8) belgilangan balandlikda vertikal kesilgan matn (line-clamp emas, overflow hidden)
  for (const el of document.querySelectorAll('[dir=auto]')) {
    // Ikonka shriftidagi belgilar (Private Use Area) matn emas.
    if (!vis(el) || offscreenLayer(el) || !/[\p{L}\p{N}]/u.test(el.textContent)) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
    let p = el.parentElement;
    for (let i = 0; p && i < 4; i++, p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowY !== 'hidden' || s.overflowX !== 'hidden') continue;
      const pr = p.getBoundingClientRect();
      if (pr.height > 0 && r.top >= pr.top - 1 && r.top < pr.bottom && r.bottom > pr.bottom + 2) {
        issues.push({ t: 'text-cut', d: `${name(el)} ${Math.round(r.bottom - pr.bottom)}px` });
        break;
      }
    }
  }
  // 8b) telefon/kod maydonidagi raqam (erkin matn surilishi normal) sig'maydi (boshi yoki oxiri ko'rinmaydi)
  for (const el of document.querySelectorAll(
    'input[type=tel],input[inputmode=tel],input[inputmode=numeric]',
  ))
    if (vis(el) && el.value && el.scrollWidth > el.clientWidth + 1)
      issues.push({ t: 'input-cut', d: `${name(el)} ${el.scrollWidth - el.clientWidth}px` });
  // 9) kontrast (WCAG AA: 4.5, yirik matn 3): faqat fon bir xil rangli bo'lganda ishonchli hisoblanadi
  const rgb = (c) => {
    const m = c.match(/[\d.]+/g);
    return m ? m.map(Number) : [0, 0, 0, 0];
  };
  const lum = (c) => {
    const f = c.slice(0, 3).map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
  };
  const low = new Set();
  for (const el of document.querySelectorAll('[dir=auto]')) {
    if (
      !vis(el) ||
      offscreenLayer(el) ||
      ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    )
      continue;
    if (el.closest('[aria-disabled=true]')) continue;
    const s = getComputedStyle(el);
    const layers = [];
    let p = el,
      solid = null,
      unknown = false,
      op = 1;
    while (p) {
      const ps = getComputedStyle(p);
      op *= Number(ps.opacity);
      if (
        ps.backgroundImage !== 'none' ||
        (p !== el &&
          [...p.children].some(
            (c) =>
              !c.contains(el) &&
              getComputedStyle(c).position === 'absolute' &&
              c.getBoundingClientRect().height > 40,
          ))
      ) {
        unknown = true;
        break;
      }
      const c = rgb(ps.backgroundColor);
      const a = c[3] === undefined ? 1 : c[3];
      if (a >= 1) {
        solid = c;
        break;
      }
      if (a > 0) layers.push([c, a]);
      p = p.parentElement;
    }
    if (unknown || op < 0.99) continue;
    let bg = solid || [9, 9, 11];
    for (const [c, a] of layers.reverse()) bg = [0, 1, 2].map((i) => c[i] * a + bg[i] * (1 - a));
    let fg = rgb(s.color);
    const fa = fg[3] === undefined ? 1 : fg[3];
    fg = [0, 1, 2].map((i) => fg[i] * fa + bg[i] * (1 - fa));
    const L1 = lum(fg),
      L2 = lum(bg),
      ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(s.fontSize),
      large = size >= 24 || (size >= 18.6 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5) - 0.05) low.add(`${name(el).slice(0, 30)} ${ratio.toFixed(1)}`);
  }
  for (const c of [...low].slice(0, 8)) issues.push({ t: 'contrast', d: c });
  // 9b) so'z o'rtasidan bo'lingan (joy yetmagan ustun: "MAS/TER/CARD")
  const broken = new Set();
  for (const el of document.querySelectorAll('[dir=auto]')) {
    if (!vis(el) || offscreenLayer(el)) continue;
    for (const n of el.childNodes) {
      if (n.nodeType !== 3) continue;
      for (const m of n.textContent.matchAll(/[\p{L}\p{N}ʻʼ’‘]{3,}/gu)) {
        const range = document.createRange();
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        const tops = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.top);
        if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 4)
          broken.add(m[0].slice(0, 30));
      }
    }
  }
  for (const w of [...broken].slice(0, 8)) issues.push({ t: 'word-break', d: w });
  // 10) proporsiyasi buzilgan rasm
  for (const el of document.querySelectorAll('img')) {
    if (!vis(el) || !el.naturalWidth) continue;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (
      s.objectFit === 'fill' &&
      Math.abs(r.width / r.height - el.naturalWidth / el.naturalHeight) > 0.05
    )
      issues.push({ t: 'image-distorted', d: el.src.slice(-40) });
  }
  return issues;
}

/**
 * Asosiy aylantiriladigan konteynerni bir bosqich pastga suradi; oxiriga yetgan bo'lsa — false. pageAudit faqat ekrandagi
 * qismni ko'radi, shuning uchun capture.js har bosqichda uni qayta ishga tushiradi.
 */
function scrollStep() {
  const el = [...document.querySelectorAll('div')]
    .filter((e) => {
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      return (
        (s.overflowY === 'auto' || s.overflowY === 'scroll') &&
        e.scrollHeight > e.clientHeight + 4 &&
        e.clientHeight > innerHeight * 0.4 &&
        r.top < innerHeight * 0.5 &&
        r.bottom > innerHeight * 0.4
      );
    })
    .at(-1);
  if (!el) return false;
  const before = el.scrollTop;
  el.scrollTop = before + el.clientHeight * 0.6;
  return el.scrollTop > before + 2;
}

// Hamma scroll konteynerlarini oxirigacha surib, oxirgi kontent pastki panel (tab+mini) ostida qolmaganini tekshirish
function bottomOverlapAudit() {
  const vh = innerHeight;
  const chromeWrap = document.querySelector('[data-testid="bottom-chrome"]');
  if (!chromeWrap) return [];
  const chromeTop = chromeWrap.getBoundingClientRect().top + 24; // gradient fade 24px
  const sc = [...document.querySelectorAll('div')].filter((el) => {
    const s = getComputedStyle(el);
    return (
      (s.overflowY === 'auto' || s.overflowY === 'scroll') &&
      el.scrollHeight > el.clientHeight + 4 &&
      el.clientHeight > vh * 0.5 &&
      !chromeWrap.contains(el)
    );
  });
  const out = [];
  for (const el of sc) {
    el.scrollTop = el.scrollHeight;
    const r = el.getBoundingClientRect();
    if (r.top >= vh) continue;
    let maxB = 0,
      who = '';
    for (const c of el.querySelectorAll('[dir=auto],[role=button],img')) {
      const cr = c.getBoundingClientRect();
      if (cr.height === 0 || cr.width === 0) continue;
      if (cr.bottom > maxB) {
        maxB = cr.bottom;
        who = (c.getAttribute('aria-label') || c.textContent || '').trim().slice(0, 30);
      }
    }
    if (maxB > chromeTop + 1)
      out.push({
        t: 'under-bottom-chrome',
        d: `${who}: ${Math.round(maxB)} > ${Math.round(chromeTop)}`,
      });
  }
  return out;
}

module.exports = { pageAudit, scrollStep, bottomOverlapAudit };
