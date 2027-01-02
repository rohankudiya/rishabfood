// WhatsApp ordering (Level 1): add dishes from the menu to a cart, then send the order
// as a ready-made WhatsApp message to the restaurant. No server; the cart lives in localStorage.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const inr = (n) => `₹${n.toLocaleString('en-IN')}`;
const STORE = 'rf-cart-v1';
const MAX_QTY = 20; // per line; stops prank orders like 99 biryanis

const cart = new Map(); // key -> { name, label, price (number | null for MRP), qty }
const keyOf = (name, label = '') => `${name}|${label}`;

/* ---------- markup used by the menu (main.js dishHtml) ---------- */

function addAttrs(d, p) {
  const label = p ? p.label : '';
  const price = p ? p.price : d.price;
  return `data-add="${esc(keyOf(d.name, label))}" data-name="${esc(d.name)}" data-label="${esc(label)}" data-price="${typeof price === 'number' ? price : ''}"`;
}

// Half / Full price pills become add buttons.
export function orderPill(d, p) {
  return `<button type="button" class="pill" ${addAttrs(d, p)} aria-label="Add ${esc(d.name)}, ${esc(p.label)}, ${inr(p.price)}">${esc(p.label)} <b>${p.price.toLocaleString('en-IN')}</b><span class="pill__qty" data-pill-qty aria-hidden="true">+</span></button>`;
}

// Single-price dishes get an Add button that turns into a − 1 + stepper.
export function orderAdd(d) {
  const key = esc(keyOf(d.name));
  return `<div class="dish__order" data-stepper="${key}">
    <button type="button" class="add" ${addAttrs(d)} aria-label="Add ${esc(d.name)}">Add <span aria-hidden="true">+</span></button>
    <div class="step" hidden>
      <button type="button" data-dec="${key}" aria-label="One less ${esc(d.name)}">−</button>
      <output data-step-qty aria-live="polite"></output>
      <button type="button" ${addAttrs(d)} aria-label="One more ${esc(d.name)}">+</button>
    </div>
  </div>`;
}

/* ---------- cart ---------- */

// Prices always come from today's menu, never from the saved cart or the button:
// a saved cart can be weeks old, and page markup can be edited.
const livePrices = new Map(); // key -> price (null for MRP items)
let cartNotice = '';
function load(menu) {
  menu.sections.forEach((s) => s.groups.forEach((g) => g.items.forEach((d) => {
    if (d.prices) d.prices.forEach((p) => livePrices.set(keyOf(d.name, p.label), p.price));
    else livePrices.set(keyOf(d.name), typeof d.price === 'number' ? d.price : null);
  })));
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(STORE) || '[]'); } catch { /* ignore */ }
  let dropped = false;
  let repriced = false;
  saved.forEach((l) => {
    const key = keyOf(l.name, l.label);
    if (!livePrices.has(key)) { dropped = true; return; }
    const price = livePrices.get(key);
    if (price !== l.price) repriced = true;
    cart.set(key, { name: l.name, label: l.label || '', price, qty: Math.min(Math.max(1, l.qty | 0), MAX_QTY) });
  });
  cartNotice = [
    dropped && 'Some dishes in your saved order are no longer on the menu, so we removed them.',
    repriced && 'Prices in your saved order were updated to today’s menu.',
  ].filter(Boolean).join(' ');
  if (dropped || repriced) save();
}
const save = () => localStorage.setItem(STORE, JSON.stringify([...cart.values()]));

function add(el) {
  const key = el.dataset.add;
  if (!livePrices.has(key)) return;
  const line = cart.get(key) || { name: el.dataset.name, label: el.dataset.label, price: livePrices.get(key), qty: 0 };
  if (line.qty >= MAX_QTY) return;
  line.qty++;
  cart.set(key, line);
  changed(key);
}
function dec(key) {
  const line = cart.get(key);
  if (!line) return;
  if (--line.qty <= 0) cart.delete(key);
  changed(key);
}
function totals() {
  let items = 0; let sum = 0; let mrp = false;
  cart.forEach((l) => { items += l.qty; if (l.price == null) mrp = true; else sum += l.price * l.qty; });
  return { items, sum, mrp };
}

// Delivery has a minimum order (site.json delivery). MRP items have no price here, so they don't count.
const shortOfMin = () => `Add ${inr(siteRef.delivery.minOrder - totals().sum)} more for delivery, or choose Pickup.`;

/* ---------- UI ---------- */

let ui;
let bumpKey = null;
function changed(key) {
  bumpKey = key;
  save();
  sync();
}

function sync() {
  const { items, sum, mrp } = totals();

  $$('[data-stepper]').forEach((box) => {
    const q = cart.get(box.dataset.stepper)?.qty || 0;
    $('.add', box).hidden = q > 0;
    $('.step', box).hidden = q === 0;
    $('[data-step-qty]', box).textContent = q || '';
  });
  $$('.pill[data-add]').forEach((b) => {
    const q = cart.get(b.dataset.add)?.qty || 0;
    b.classList.toggle('is-in', q > 0);
    $('[data-pill-qty]', b).textContent = q ? `×${q}` : '+';
  });
  if (bumpKey) {
    $$(`[data-stepper="${CSS.escape(bumpKey)}"] [data-step-qty], .pill[data-add="${CSS.escape(bumpKey)}"] [data-pill-qty]`).forEach(bump);
    bumpKey = null;
  }

  ui.bar.classList.toggle('is-on', items > 0);
  ui.bar.inert = items === 0;
  $('[data-cart-count]', ui.bar).textContent = `${items} item${items === 1 ? '' : 's'}`;
  $('[data-cart-total]', ui.bar).textContent = inr(sum) + (mrp ? ' + MRP' : '');

  ui.lines.innerHTML = [...cart.entries()].map(([key, l]) => `
    <li>
      <span class="oline__name">${esc(l.name)}${l.label ? ` <small>${esc(l.label)}</small>` : ''}</span>
      <span class="step">
        <button type="button" data-dec="${esc(key)}" aria-label="One less ${esc(l.name)}">−</button>
        <output>${l.qty}</output>
        <button type="button" data-add="${esc(key)}" data-name="${esc(l.name)}" data-label="${esc(l.label)}" data-price="${l.price ?? ''}" aria-label="One more ${esc(l.name)}">+</button>
      </span>
      <span class="oline__sum">${l.price == null ? 'MRP' : inr(l.price * l.qty)}</span>
    </li>`).join('');
  $('[data-sum]', ui.dialog).textContent = inr(sum) + (mrp ? ' + MRP items' : '');
  $('[data-cart-notice]', ui.dialog).textContent = cartNotice;
  $('[data-order-err]', ui.dialog).textContent = '';
  const { area, minOrder } = siteRef.delivery;
  $('[data-delivery-note]', ui.dialog).textContent = `Free home delivery, only in ${area}. Minimum order ${inr(minOrder)}.${sum < minOrder ? ` ${shortOfMin()}` : ''}`;
  $$('[data-add]').forEach((b) => { b.disabled = (cart.get(b.dataset.add)?.qty || 0) >= MAX_QTY; });
  if (items === 0 && ui.dialog.open && ui.done.hidden) close();
}

function bump(el) {
  el.classList.remove('bump');
  void el.offsetWidth; // restart the animation
  el.classList.add('bump');
}

/* ---------- opening hours (site.json orderHours, Indian time) ---------- */

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const to12 = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
function openState(hours, date = new Date()) {
  if (!hours?.open || !hours?.close) return { open: true };
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((p) => [p.type, p.value]));
  const now = +parts.hour * 60 + +parts.minute;
  const o = toMin(hours.open);
  const c = toMin(hours.close);
  const inHours = c > o ? now >= o && now < c : now >= o || now < c; // close after midnight wraps
  if ((hours.closedDays || []).includes(DAYS.indexOf(parts.weekday))) return { open: false, text: 'We’re closed today.' };
  return inHours ? { open: true } : { open: false, text: `We’re closed now. Orders open at ${to12(hours.open)}.` };
}
let siteRef = {};
function refreshOpen() {
  const st = openState(siteRef.orderHours);
  $('.order__send', ui.dialog).disabled = !st.open;
  $('[data-closed]', ui.dialog).textContent = st.open ? '' : `${st.text} Your order stays saved here, so you can send it then.`;
  return st.open;
}

function orderId() {
  const d = new Date();
  const dm = String(d.getDate()).padStart(2, '0') + String(d.getMonth() + 1).padStart(2, '0');
  return `RF-${dm}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
}

function message(id, f) {
  const { sum, mrp } = totals();
  const lines = [...cart.values()].map((l) =>
    `${l.qty} × ${l.name}${l.label ? ` (${l.label})` : ''} = ${l.price == null ? 'MRP' : inr(l.price * l.qty)}`);
  return [
    `*New order ${id}*`,
    'from the Rishab Food website',
    '',
    ...lines,
    '',
    `*Total: ${inr(sum)}*${mrp ? ' + MRP items' : ''}`,
    'Taxes/packaging as applicable',
    f.type === 'Delivery' ? `Delivery: free, only in ${siteRef.delivery.area}` : null,
    '',
    `Type: ${f.type}`,
    `Name: ${f.name}`,
    f.type === 'Delivery' ? `Address: ${f.address}` : null,
    `Payment: ${f.payment}`,
    f.note ? `Note: ${f.note}` : null,
  ].filter((l) => l !== null).join('\n');
}

let lenisRef = null;
function open() {
  ui.done.hidden = true;
  ui.main.hidden = false;
  $('[data-order-err]', ui.dialog).textContent = '';
  refreshOpen();
  ui.dialog.showModal();
  document.documentElement.classList.add('order-open');
  lenisRef?.stop();
}
function close() {
  ui.dialog.close();
}

export function initOrder({ site, menu, lenis }) {
  // No WhatsApp number, no ordering: otherwise wa.me would open a "choose a contact" screen.
  if (!site.whatsapp) { document.documentElement.classList.add('no-order'); return; }
  lenisRef = lenis;
  siteRef = site;
  load(menu);

  document.body.insertAdjacentHTML('beforeend', `
  <div class="cartbar" data-cartbar>
    <button type="button" class="cartbar__btn" data-open-order>
      <span class="cartbar__info"><span data-cart-count></span><b data-cart-total></b></span>
      <span class="cartbar__cta">Review order <span aria-hidden="true">→</span></span>
    </button>
  </div>
  <dialog class="order" data-order aria-labelledby="order-title" data-lenis-prevent>
    <form class="order__form" data-order-form novalidate>
      <header class="order__head">
        <h2 id="order-title">Your order</h2>
        <button type="button" class="order__close" data-close-order aria-label="Close">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </header>
      <div class="order__main" data-order-main>
        <div class="order__body">
          <p class="order__notice" data-cart-notice role="status"></p>
          <ul class="order__lines" data-order-lines></ul>
          <fieldset class="seg" data-type>
            <legend>Pickup or delivery?</legend>
            <label><input type="radio" name="type" value="Pickup" checked><span>Pickup</span></label>
            <label><input type="radio" name="type" value="Delivery"><span>Delivery</span></label>
          </fieldset>
          <p class="order__notice" data-delivery-note hidden></p>
          <label class="field"><span>Your name</span><input name="name" autocomplete="name" maxlength="60" required></label>
          <label class="field" data-address hidden><span>Delivery address</span><textarea name="address" rows="2" autocomplete="street-address" maxlength="300"></textarea></label>
          <fieldset class="seg">
            <legend>Payment</legend>
            <label><input type="radio" name="payment" value="UPI" checked><span>UPI</span></label>
            <label><input type="radio" name="payment" value="Cash"><span>Cash</span></label>
          </fieldset>
          <label class="field"><span>Note for the kitchen <i>optional</i></span><textarea name="note" rows="2" maxlength="200" placeholder="Less spicy, no onion…"></textarea></label>
        </div>
        <footer class="order__foot">
          <p class="order__total"><span>Total</span><b data-sum></b></p>
          <p class="order__tax">Taxes and packaging as applicable</p>
          <p class="order__closed" data-closed role="status"></p>
          <p class="order__err" data-order-err role="alert"></p>
          <button class="btn btn--solid order__send" type="submit">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21l1.6-4.6A9 9 0 1 1 8 19.6z"/></svg>
            Send order on WhatsApp
          </button>
          <p class="order__fine">WhatsApp opens with your order typed out. Nothing is shared until you tap send there, and Rishab Food then confirms the total and time in the chat. Your details are used only for this order: <a href="policies.html#privacy" target="_blank" rel="noopener">privacy and ordering terms</a>.</p>
        </footer>
      </div>
      <div class="order__done" data-order-done hidden>
        <p class="order__done-id" data-done-id></p>
        <h3>Your order is ready in WhatsApp</h3>
        <p>Tap <b>send</b> in WhatsApp to place it. Rishab Food replies there to confirm.</p>
        <a class="btn btn--ghost order__retry" data-retry target="_blank" rel="noopener">WhatsApp didn't open? Try again</a>
        <button type="button" class="btn btn--ghost order__retry" data-copy>Copy order</button>
        <p class="order__fine" data-alt></p>
        <button type="button" class="btn btn--solid" data-close-order>Back to the menu</button>
      </div>
    </form>
  </dialog>`);

  ui = {
    bar: $('[data-cartbar]'),
    dialog: $('[data-order]'),
    lines: $('[data-order-lines]'),
    main: $('[data-order-main]'),
    done: $('[data-order-done]'),
  };
  const form = $('[data-order-form]');
  const fe = form.elements;

  // one listener for every add / remove button, in the menu and in the order sheet
  document.addEventListener('click', (e) => {
    const addBtn = e.target.closest('[data-add]');
    if (addBtn) return add(addBtn);
    const decBtn = e.target.closest('[data-dec]');
    if (decBtn) return dec(decBtn.dataset.dec);
    if (e.target.closest('[data-open-order]')) return open();
    if (e.target.closest('[data-close-order]')) return close();
    if (e.target === ui.dialog) close(); // backdrop click
  });
  ui.dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('order-open');
    lenisRef?.start();
  });

  form.addEventListener('change', () => {
    const delivery = fe.type.value === 'Delivery';
    $('[data-address]', form).hidden = !delivery;
    $('[data-delivery-note]', form).hidden = !delivery;
    $('[data-order-err]', form).textContent = '';
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = {
      type: fe.type.value,
      name: fe.name.value.trim(),
      address: fe.address.value.trim(),
      payment: fe.payment.value,
      note: fe.note.value.trim(),
    };
    const err = $('[data-order-err]', form);
    if (!refreshOpen()) { err.textContent = ''; return; }
    if (f.type === 'Delivery' && totals().sum < site.delivery.minOrder) { err.textContent = shortOfMin(); return; }
    if (!f.name) { err.textContent = 'Please add your name.'; fe.name.focus(); return; }
    if (f.type === 'Delivery' && !f.address) { err.textContent = 'Please add the delivery address.'; fe.address.focus(); return; }
    err.textContent = '';

    const id = orderId();
    const num = (site.whatsapp || '').replace(/\D/g, '');
    const text = message(id, f);
    const url = `https://wa.me/${num}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener');

    $('[data-done-id]', form).textContent = `Order ${id}`;
    $('[data-retry]', form).href = url;
    $('[data-alt]', form).textContent = `No WhatsApp on this device? Copy the order and send it to ${site.whatsapp}.`;
    lastText = text;
    ui.main.hidden = true;
    ui.done.hidden = false;
    // Empty the cart once the order is handed to WhatsApp, so it can't be sent twice by accident.
    // "Try again" and "Copy order" still carry this order.
    cart.clear();
    cartNotice = '';
    fe.note.value = '';
    save();
    sync();
  });

  let lastText = '';
  $('[data-copy]', form).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(lastText);
    } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: lastText });
      form.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    btn.textContent = 'Copied ✓';
    setTimeout(() => { btn.textContent = 'Copy order'; }, 2000);
  });

  sync();
}
