// Rishab Food prototype: page logic.
// Smooth scroll (Lenis) drives one shared scroll state that the CSS-3D bits and the WebGL kitchen both read,
// so every motion is scrubbed by the scroll position and plays backwards when you scroll up.

import Lenis from 'lenis';
import { initOrder, orderAdd, orderPill } from './order.js';
import { initDinner } from './dinner.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isPhone = () => innerWidth <= 860;

// Shared with the 3D scene
export const state = {
  hero: 0,        // 0..1 through the hero
  fires: 0,       // 0..4 through the four fires (fractional)
  kilo: 0,        // 0..1 kilo band passing through the viewport
  visit: 0,       // 0..1 visit section entering
  velocity: 0,    // smoothed scroll velocity
  pointerX: 0, pointerY: 0,
  phone: isPhone(),
  reduced,
};

const data = { menu: null, site: null, photos: null };

async function boot() {
  splitTitle();
  // The offline demo build embeds the data in the page (window.__OFFLINE_DATA__); the dev site fetches it.
  const offline = window.__OFFLINE_DATA__;
  const [menu, site, photos] = offline
    ? [offline.menu, offline.site, { photos: offline.photos }]
    : await Promise.all(['data/menu.json', 'data/site.json', 'data/photos.json'].map((u) => fetch(u).then((r) => r.json())));
  Object.assign(data, { menu, site, photos: photos.photos });

  wirePhotos();
  wireContacts();
  renderKilo();
  renderMenu();
  renderTunnel();
  renderCredits();
  wireNav();

  const lenis = reduced ? null : new Lenis({ lerp: 0.11, wheelMultiplier: 0.9 });
  wireAnchors(lenis);
  initOrder({ site, menu, lenis });
  initDinner({ reduced });

  addEventListener('pointermove', (e) => {
    state.pointerX = (e.clientX / innerWidth) * 2 - 1;
    state.pointerY = (e.clientY / innerHeight) * 2 - 1;
  }, { passive: true });
  addEventListener('resize', () => { state.phone = isPhone(); layoutTunnel(); }, { passive: true });

  // The 3D kitchen loads after the page is usable.
  const canvas = $('#scene');
  let scene = null;
  import('./scene.js')
    .then((m) => { scene = m.createKitchen(canvas, state); if (scene) canvas.classList.add('is-ready'); })
    .catch((err) => console.warn('3D scene unavailable, showing the still background.', err));

  let lastY = scrollY;
  const tick = (t) => {
    lenis?.raf(t);
    const y = scrollY;
    state.velocity = lerp(state.velocity, y - lastY, 0.12);
    lastY = y;
    measure();
    applyCss();
    scene?.render(t);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/* ---------------- scroll measurement ---------------- */

function progressThrough(el) {
  // 0 when the section's top hits the viewport top, 1 when its bottom hits the viewport bottom (pinned sections)
  const r = el.getBoundingClientRect();
  const span = r.height - innerHeight;
  return span > 0 ? clamp(-r.top / span) : clamp(-r.top / innerHeight);
}
function progressPassing(el) {
  // 0 when the section's top enters at the bottom, 1 when its bottom leaves at the top
  const r = el.getBoundingClientRect();
  return clamp((innerHeight - r.top) / (r.height + innerHeight));
}
function progressEntering(el) {
  const r = el.getBoundingClientRect();
  return clamp((innerHeight - r.top) / innerHeight);
}

const els = {};
function measure() {
  els.hero ??= $('[data-section="hero"]');
  els.fires ??= $('[data-section="fires"]');
  els.kilo ??= $('[data-section="kilo"]');
  els.visit ??= $('[data-section="visit"]');
  els.tunnel ??= $('[data-section="tunnel"]');
  els.menu ??= $('[data-section="menu"]');

  state.hero = progressThrough(els.hero);
  state.fires = progressThrough(els.fires) * 4;
  state.kilo = progressPassing(els.kilo);
  state.visit = progressEntering(els.visit);
  state.tunnelP = progressThrough(els.tunnel);
  const m = els.menu.getBoundingClientRect();
  state.menuCovers = m.top <= 0 && m.bottom >= innerHeight;
  state.menuInView = m.top < innerHeight && m.bottom > 0;
  els.menuBody ??= $('[data-menu-body]');
  if (els.menuBody) { // document top from offsets, which the bend's own transform doesn't change
    let top = 0;
    for (let el = els.menuBody; el; el = el.offsetParent) top += el.offsetTop;
    state.menuBodyTop = top;
  }
  const t = els.tunnel.getBoundingClientRect();
  state.tunnelCovers = t.top <= 0 && t.bottom >= innerHeight;
}

/* ---------------- CSS-side scroll choreography ---------------- */

let activeFire = -1;
function applyCss() {
  // Hero copy lifts away as the camera tips into the oven
  const hc = $('.hero__content');
  const h = clamp((state.hero - 0.25) / 0.6);
  hc.style.transform = `translate3d(0, ${-h * 120}px, 0)`;
  hc.style.opacity = String(1 - h);
  $('.hero__cue').style.opacity = String(1 - clamp(state.hero * 6));

  // The four fires: which panel is up, and the photo card turning in 3D with the scroll
  const f = state.fires;
  const idx = Math.min(3, Math.floor(f + 0.08));
  if (idx !== activeFire) {
    activeFire = idx;
    $$('.fire').forEach((p, i) => {
      p.classList.toggle('is-active', i === idx);
      p.classList.toggle('is-before', i < idx);
    });
    $$('.fires__rail li').forEach((li, i) => li.classList.toggle('is-active', i === idx));
  }
  const local = f - idx; // 0..1 within the active fire
  const photo = $$('.fire__photo')[idx];
  if (photo) {
    photo.style.setProperty('--ry', `${lerp(-22, 18, local)}deg`);
    photo.style.setProperty('--rx', `${lerp(6, -4, local)}deg`);
  }
  $('[data-fires-bar]').style.transform = `scaleX(${f / 4})`;

  // Kilo numbers tip up out of the table as the band scrolls in, and fall back as it leaves
  const k = state.kilo;
  $$('.kilo__grid li').forEach((li, i) => {
    const enter = clamp((k - 0.12 - i * 0.035) / 0.22);
    const leave = clamp((k - 0.78 + i * 0.02) / 0.2);
    li.style.setProperty('--kx', `${(1 - enter) * 75 - leave * 60}deg`);
    li.style.opacity = String(Math.min(enter, 1 - leave * 0.8));
  });

  // Menu: the page bends slightly with scroll speed, then springs flat. The bend pivots on the middle of the
  // screen: pivoting on the middle of the (very tall) menu threw the visible part at the camera, hugely magnified.
  const mb = els.menuBody;
  if (mb && !reduced) {
    const bend = state.menuInView ? clamp(state.velocity * 0.12, -3.5, 3.5) : 0;
    if (Math.abs(bend) < 0.02) mb.style.transform = '';
    else {
      mb.style.transformOrigin = `50% ${scrollY + innerHeight / 2 - state.menuBodyTop}px`;
      mb.style.transform = `perspective(1400px) rotateX(${-bend}deg)`;
    }
  }

  updateTunnel();
  updateNav();
}

/* ---------------- hero title split ---------------- */

function splitTitle() {
  const h1 = $('[data-split]');
  const words = h1.textContent.trim().split(/\s+/);
  h1.setAttribute('aria-label', h1.textContent.trim());
  h1.innerHTML = words
    .map((w, i) => `<span class="w" aria-hidden="true"><span style="animation-delay:${0.15 + i * 0.09}s">${w}</span></span>`)
    .join(' ');
  $$('[data-enter]').forEach((el, i) => (el.style.animationDelay = `${0.1 + i * 0.12}s`));
}

/* ---------------- photos (stand-ins from Wikimedia Commons, served from assets/photos) ---------------- */

const photoUrl = (p) => p.src || `assets/photos/${p.id}.webp`; // the offline demo sets src
function wirePhotos() {
  const byId = Object.fromEntries(data.photos.map((p) => [p.id, p]));
  $$('img[data-photo]').forEach((img) => {
    const p = byId[img.dataset.photo];
    if (!p) return;
    img.src = photoUrl(p);
    img.alt = p.alt;
    img.loading = 'lazy';
    img.decoding = 'async';
  });
}

/* ---------------- contacts (placeholders until the client sends them) ---------------- */

function wireContacts() {
  const s = data.site;
  const digits = (v) => v.replace(/[^\d+]/g, '');
  $$('[data-call]').forEach((a) => {
    if (s.phone) a.href = `tel:${digits(s.phone)}`;
  });
  $$('[data-whatsapp]').forEach((a) => {
    if (s.whatsapp) {
      a.href = `https://wa.me/${digits(s.whatsapp).replace('+', '')}?text=${encodeURIComponent('Hi Rishab Food, I would like to order:')}`;
      a.target = '_blank'; a.rel = 'noopener';
    }
  });
  $$('[data-directions]').forEach((a) => {
    if (s.mapsUrl) { a.href = s.mapsUrl; a.target = '_blank'; a.rel = 'noopener'; }
    else a.setAttribute('aria-disabled', 'true');
  });

  const callLinks = [s.phone, s.phone2].filter(Boolean).map((n) => `<a href="tel:${digits(n)}">${n}</a>`).join('<br>');
  const todo = (label) => `<span class="todo">Add ${label}</span>`;
  const rows = [
    ['Address', s.address ? `<a href="${s.pinUrl}" target="_blank" rel="noopener">${s.address}</a>` : todo('address')],
    ['Hours', s.hours || todo('opening hours')],
    ['Service', `${s.service}<br><small>Free home delivery, only in ${s.delivery.area}. Minimum order ₹${s.delivery.minOrder}.</small>`],
    ['Call', callLinks || todo('phone number')],
    ['WhatsApp', s.whatsapp || todo('WhatsApp number')],
    ['Instagram', s.instagram ? `<a href="https://www.instagram.com/${s.instagram}/" target="_blank" rel="noopener">@${s.instagram}</a>` : todo('handle')],
  ];
  $('[data-visit-list]').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');

  const note = `${data.menu.note}.${s.fssai ? ` FSSAI Lic. No. ${s.fssai}.` : ''}`;
  $('[data-foot-note]').textContent = note;
  $('[data-menu-note]').textContent = note;
}

/* ---------------- kilo band ---------------- */

function renderKilo() {
  const kilo = data.menu.sections.find((s) => s.byKilo).byKilo;
  $('[data-kilo]').innerHTML = kilo
    .map((k) => `<li>
      <span class="kilo__label"><i class="mark ${k.veg ? 'mark--veg' : 'mark--nonveg'}" aria-hidden="true"></i>${k.label}</span>
      <span class="kilo__price"><small>₹</small>${k.price.toLocaleString('en-IN')}</span>
      <span class="kilo__unit">per kg</span>
    </li>`)
    .join('');
}

/* ---------------- menu ---------------- */

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (p) => (typeof p === 'number' ? p.toLocaleString('en-IN') : p);

function renderMenu() {
  const { sections } = data.menu;
  $('[data-menu-tabs]').innerHTML = sections
    .map((s) => `<a href="#m-${s.id}" data-tab="${s.id}">${esc(s.name)} <span lang="hi">${s.hi}</span></a>`)
    .join('');

  $('[data-menu-body]').innerHTML = sections
    .map((s) => `
    <section class="msec" id="m-${s.id}" data-msec="${s.id}" aria-labelledby="mh-${s.id}">
      <header class="msec__head">
        <span class="msec__hi" lang="hi" aria-hidden="true">${s.hi}</span>
        <p class="msec__kicker">${esc(s.kicker)}</p>
        <h3 class="msec__name" id="mh-${s.id}">${esc(s.name)}</h3>
        <p class="msec__intro">${esc(s.intro)}</p>
      </header>
      ${s.groups.map((g) => `
        <div class="mgroup">
          <h4 class="mgroup__name">${esc(g.name)} <span lang="hi">${g.hi}</span></h4>
          <ul class="mgrid">
            ${g.items.map((d) => dishHtml(d)).join('')}
          </ul>
        </div>`).join('')}
      ${s.footnote ? `<p class="msec__foot">${esc(s.footnote)}</p>` : ''}
    </section>`)
    .join('') + `<p class="menu__empty" data-menu-empty hidden></p>`;

  // filters
  let diet = 'all';
  let query = '';
  const apply = () => {
    const q = query.trim().toLowerCase();
    let shown = 0;
    $$('.msec').forEach((sec) => {
      let secCount = 0;
      $$('.mgroup', sec).forEach((g) => {
        let gCount = 0;
        $$('.dish', g).forEach((li) => {
          const okDiet = diet === 'all' || (diet === 'veg') === (li.dataset.veg === '1');
          const okQ = !q || li.dataset.search.includes(q);
          const on = okDiet && okQ;
          li.hidden = !on;
          const nameEl = $('.dish__name-text', li);
          nameEl.innerHTML = on && q ? highlight(nameEl.dataset.raw, q) : esc(nameEl.dataset.raw);
          if (on) gCount++;
        });
        g.hidden = gCount === 0;
        secCount += gCount;
      });
      sec.hidden = secCount === 0;
      $(`[data-tab="${sec.dataset.msec}"]`).style.display = secCount ? '' : 'none';
      shown += secCount;
    });
    const empty = $('[data-menu-empty]');
    empty.hidden = shown > 0;
    empty.textContent = shown ? '' : `No dish matches “${query.trim()}”. Try “paneer”, “tikka” or “biryani”.`;
  };
  $('[data-menu-search]').addEventListener('input', (e) => { query = e.target.value; apply(); });
  $$('[data-diet] button').forEach((b) =>
    b.addEventListener('click', () => {
      diet = b.dataset.dietValue;
      $$('[data-diet] button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      apply();
    })
  );

  // active tab follows the section in view
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      const id = en.target.dataset.msec;
      $$('[data-tab]').forEach((a) => a.classList.toggle('is-active', a.dataset.tab === id));
      const tab = $(`[data-tab="${id}"]`);
      tab?.parentElement.scrollTo({ left: tab.offsetLeft - 20, behavior: reduced ? 'auto' : 'smooth' });
    });
  }, { rootMargin: '-35% 0px -60% 0px' });
  $$('.msec').forEach((s) => io.observe(s));
}

function dishHtml(d) {
  const search = `${d.name} ${d.desc} ${(d.prices || []).map((p) => p.label).join(' ')}`.toLowerCase();
  const single = d.prices ? '' : `<span class="dish__price">${fmt(d.price)}</span>`;
  const multi = d.prices
    ? `<div class="dish__prices">${d.prices.map((p) => orderPill(d, p)).join('')}</div>`
    : orderAdd(d);
  return `<li class="dish" data-veg="${d.veg ? 1 : 0}" data-search="${esc(search)}">
    <i class="mark ${d.veg ? 'mark--veg' : 'mark--nonveg'}" role="img" aria-label="${d.veg ? 'Vegetarian' : 'Non-vegetarian'}"></i>
    <span class="dish__name"><span class="dish__name-text" data-raw="${esc(d.name)}">${esc(d.name)}</span>${d.tag ? `<b class="tag">${esc(d.tag)}</b>` : ''}</span>
    ${single}
    <p class="dish__desc">${esc(d.desc)}</p>
    ${multi}
  </li>`;
}

function highlight(text, q) {
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return esc(text);
  return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length));
}

/* ---------------- tunnel gallery (CSS 3D) ---------------- */

const tunnel = { items: [], depth: 0 };
function renderTunnel() {
  const world = $('[data-tunnel]');
  const order = ['kebab-fire', 'butter-chicken', 'naan-tandoor', 'shawarma-hand', 'biryani-plate', 'paneer-tikka',
    'tandoori', 'dal-makhani', 'hot-sour', 'seekh', 'naan-stack', 'lassi', 'tandoor-oven', 'biryani-handi'];
  const byId = Object.fromEntries(data.photos.map((p) => [p.id, p]));
  world.innerHTML = order
    .map((id) => byId[id])
    .filter(Boolean)
    .map((p) => `<figure class="tunnel__item"><img src="${photoUrl(p)}" alt="${esc(p.alt)}" loading="lazy" decoding="async"></figure>`)
    .join('');
  tunnel.items = $$('.tunnel__item', world).map((el, i) => ({ el, i }));
  layoutTunnel();
}
function layoutTunnel() {
  const phone = isPhone();
  const gapZ = phone ? 700 : 900;
  const spreadX = phone ? innerWidth * 0.36 : Math.min(innerWidth * 0.34, 520);
  const spreadY = phone ? innerHeight * 0.26 : innerHeight * 0.24;
  const w = phone ? Math.min(innerWidth * 0.62, 280) : Math.min(innerWidth * 0.24, 360);
  // a slow spiral, alternating sides, so the frames never stack on the centre title
  tunnel.items.forEach((it) => {
    const a = it.i * 2.15 + 0.6;
    it.x = Math.cos(a) * spreadX;
    it.y = Math.sin(a) * spreadY;
    it.z = -(it.i + 1) * gapZ;
    it.w = w * (it.i % 3 === 0 ? 1.12 : 1);
    it.h = it.i % 2 ? it.w * 1.25 : it.w * 0.8;
    it.el.style.setProperty('--w', `${it.w}px`);
    it.el.style.setProperty('--ar', it.i % 2 ? '4 / 5' : '5 / 4');
  });
  tunnel.depth = (tunnel.items.length + 0.6) * gapZ;
}
function updateTunnel() {
  if (!tunnel.items.length) return;
  if (reduced) return;
  const p = state.tunnelP ?? 0;
  const travel = p * tunnel.depth;
  const title = $('.tunnel__title');
  title.style.opacity = String(1 - clamp(p * 9));
  title.style.transform = `translateZ(${p * 1400}px)`;
  for (const it of tunnel.items) {
    const z = it.z + travel; // camera at 0; frames come towards you
    const far = clamp((z + 4200) / 1600); // fade in from the dark
    const near = 1 - clamp((z - 120) / 520); // fade out as it passes you
    const o = Math.min(far, near);
    it.el.style.opacity = o.toFixed(3);
    it.el.style.visibility = o < 0.01 ? 'hidden' : 'visible';
    const { w, h } = it;
    const turn = it.x > 0 ? -8 : 8;
    it.el.style.transform = `translate3d(${it.x - w / 2}px, ${it.y - h / 2}px, ${z}px) rotateY(${turn}deg)`;
  }
}

/* ---------------- credits ---------------- */

function renderCredits() {
  $('[data-credits]').innerHTML = data.photos
    .map((p) => `<li><a href="https://commons.wikimedia.org/wiki/File:${encodeURIComponent(p.file)}" target="_blank" rel="noopener">${esc(p.alt)}</a>, ${esc(p.by)}, ${esc(p.licence)}</li>`)
    .join('');
}

/* ---------------- nav ---------------- */

let lastNavY = 0;
function updateNav() {
  const nav = $('[data-nav]');
  const y = scrollY;
  nav.classList.toggle('is-solid', y > 40);
  const m = els.menu.getBoundingClientRect();
  nav.classList.toggle('is-paper', m.top <= 72 && m.bottom > 72);
  const down = y > lastNavY + 2;
  const up = y < lastNavY - 2;
  if (!nav.classList.contains('is-open')) {
    if (down && y > innerHeight * 0.6) nav.classList.add('is-hidden');
    if (up) nav.classList.remove('is-hidden');
    document.documentElement.classList.toggle('nav-hidden', nav.classList.contains('is-hidden'));
  }
  lastNavY = y;
}

function wireNav() {
  const nav = $('[data-nav]');
  const btn = $('[data-nav-toggle]');
  btn.addEventListener('click', () => {
    const open = !nav.classList.contains('is-open');
    nav.classList.toggle('is-open', open);
    btn.setAttribute('aria-expanded', String(open));
    $('.sr', btn).textContent = open ? 'Close menu' : 'Open menu';
  });
  $$('#nav-links a').forEach((a) => a.addEventListener('click', () => {
    nav.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');
    $('.sr', btn).textContent = 'Open menu';
  }));
}

function wireAnchors(lenis) {
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href');
    if (id === '#' || id.length < 2) return;
    const target = document.querySelector(id);
    if (!target) return;
    e.preventDefault();
    const offset = id.startsWith('#m-') ? -(parseInt(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) + 64) : 0;
    if (lenis) lenis.scrollTo(target, { offset, duration: 1.4 });
    else target.scrollIntoView();
    history.replaceState(null, '', id);
  });
}

// Last, so every top-level const above is initialised (the offline build has no fetch await to hide this).
boot();
