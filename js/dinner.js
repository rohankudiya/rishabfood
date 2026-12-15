// The dinner, taken apart: 192 frames of an AI-generated clip, drawn to a canvas and scrubbed by the scroll.
// The frames (about 9 MB) start loading only when the section is about a screen and a half away, so the page
// opens as fast as before. Under reduced motion it shows the last frame, still, with the copy and buttons.

const N = 192;
const src = (i) => `assets/dinner/${String(i + 1).padStart(3, '0')}.webp`;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export function initDinner({ reduced }) {
  const section = document.querySelector('[data-dinner]');
  if (!section) return;
  // The offline demo is one HTML file with no frames beside it: leave the section out there.
  if (window.__OFFLINE_DATA__) {
    section.hidden = true;
    document.querySelector('[data-dinner-note]')?.setAttribute('hidden', '');
    return;
  }

  const track = section.querySelector('[data-dinner-track]');
  const canvas = section.querySelector('[data-dinner-canvas]');
  const copy = section.querySelector('[data-dinner-copy]');
  const end = section.querySelector('[data-dinner-end]');
  const cx = canvas.getContext('2d');
  const imgs = new Array(N);
  const ready = (i) => imgs[i] && imgs[i].complete && imgs[i].naturalWidth;
  let shown = -1, cur = 0, running = false;

  const draw = (i) => { if (ready(i)) { cx.drawImage(imgs[i], 0, 0, canvas.width, canvas.height); shown = i; } };
  const get = (i) => new Promise((res) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = im.onerror = res;
    im.src = src(i);
    imgs[i] = im;
  });

  if (reduced) {
    get(N - 1).then(() => draw(N - 1));
    return;
  }

  // Load: the first frame, then the rest eight at a time.
  let started = false;
  const load = async () => {
    if (started) return;
    started = true;
    await get(0); draw(0);
    for (let i = 1; i < N; i += 8) await Promise.all(Array.from({ length: Math.min(8, N - i) }, (_, k) => get(i + k)));
  };
  new IntersectionObserver((es, io) => { if (es[0].isIntersecting) { load(); io.disconnect(); } }, { rootMargin: '150% 0px' }).observe(section);

  // Draw only while the section is on screen.
  const tick = () => {
    if (!running) return;
    const r = track.getBoundingClientRect();
    const p = clamp(-r.top / (r.height - innerHeight));
    const target = clamp((p - 0.06) / 0.74) * (N - 1);
    cur += (target - cur) * 0.2;
    let i = Math.round(cur);
    while (i > 0 && !ready(i)) i--;
    if (i !== shown) draw(i);
    copy.classList.toggle('is-off', p > 0.1 && p < 0.82);
    end.classList.toggle('is-on', p > 0.88);
    requestAnimationFrame(tick);
  };
  new IntersectionObserver((es) => {
    const on = es[0].isIntersecting;
    if (on && !running) { running = true; requestAnimationFrame(tick); }
    running = on;
  }).observe(track);
}
