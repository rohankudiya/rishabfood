# Security and launch record

What the Rishab Food website handles, where it could be attacked, the rules that keep it safe, and the
checklist to finish before the client's launch. Version 1.0, 11 December 2026.

## 1. What the site is

- A static website on GitHub Pages: HTML, CSS, JavaScript and JSON files. No server code.
- **No login, no accounts, no database, no file uploads, no admin panel.** Nobody signs in, so there are
  no passwords to steal and no stored customer records to leak.
- Every script, stylesheet and font is served from this site itself (`assets/vendor`, `assets/fonts`).
  The only outside requests are the stand-in photos from Wikimedia Commons, until the client's own
  photos replace them.

## 2. Data rules

| Data | Where it goes | Kept |
|---|---|---|
| Cart (dishes, quantities) | The visitor's own browser (`localStorage`) | Until the order is sent or the cart is emptied |
| Name, pickup or delivery, address, payment choice, kitchen note | Typed into a WhatsApp message on the visitor's phone. Sent only when the visitor taps send in WhatsApp | In the restaurant's WhatsApp chat |
| Phone number | Comes with the WhatsApp message itself; the site never asks for it | In the restaurant's WhatsApp chat |

- The site sets no cookies and runs no analytics, ads or tracking. If that ever changes, add a consent
  banner and update `policies.html` first.
- The site never asks for card, bank or UPI details. Payment is agreed in the WhatsApp chat.
- Text fields have length limits (name 60, address 300, note 200 characters).
- `policies.html` tells visitors all of this. Keep it in step with any change to the order flow.

## 3. Threat map: the ways in

| # | Door | What could go wrong | Risk | Protection |
|---|---|---|---|---|
| 1 | GitHub account that owns the repo | Whoever controls it can change the whole site | **High** | Two-factor sign-in on the account; nobody else gets push access |
| 2 | Domain and DNS (once bought) | A hijacked domain points customers somewhere else | **High** | Registrar account with two-factor sign-in, domain lock, auto-renew |
| 3 | Order form to WhatsApp | Fake or prank orders | Medium | Every order is confirmed by the restaurant in the chat before cooking |
| 4 | Third-party code | A compromised CDN injects code into the page | Low | Libraries copied into the site; the Content Security Policy blocks scripts from anywhere else |
| 5 | Menu and site data (`data/*.json`) | A bad edit puts script into the page | Low | The page escapes every value before showing it; the policy blocks inline scripts |
| 6 | Stand-in photos (Wikimedia) | A photo changes or disappears | Low | Only images are allowed from Wikimedia; replace them with the client's photos before launch |
| 7 | The WhatsApp number | A scammer copies the site with a different number | Low | Share only the official link; get the Google Business listing verified |

## 4. Security rules in the page

- `index.html` carries a Content Security Policy: scripts only from this site, plus the import map by
  its hash. **If you edit the import map, update its two hashes** (one per line-ending style), or the 3D
  scene and the menu stop loading. Recompute with:

  ```
  python -c "import re,hashlib,base64;s=open('index.html',encoding='utf-8').read();b=re.search(r'<script type=\"importmap\">(.*?)</script>',s,re.S).group(1);[print(base64.b64encode(hashlib.sha256(t.encode()).digest()).decode()) for t in (b.replace('\r\n','\n'),b.replace('\r\n','\n').replace('\n','\r\n'))]"
  ```

- To add an outside service (a map embed, a booking widget, analytics), add its address to the policy
  and to the privacy section of `policies.html`, and add a cookie banner if it sets cookies.
- Links that open in a new tab use `rel="noopener"`.
- The restaurant data block (`<script type="application/ld+json">`) is data, not code, so the policy doesn't block it. `build-static.py` rewrites it; don't edit it by hand.
- To update Three.js or Lenis: `npm install` the new version, copy the same files into `assets/vendor`,
  and test the 3D scene.

## 5. Launch checklist

Tick each line before the site goes live on the client's domain.

**From the client**
- [ ] FSSAI licence number (shows in the menu note when `site.json` `fssai` is filled)
- [ ] Full written address and opening hours
- [ ] Their own photographs, replacing every Wikimedia stand-in (then remove Wikimedia from the policy)
- [ ] Confirm the cooking claims are true: "marinated overnight", "roasted over charcoal" in a clay
      tandoor, "dal makhani simmers overnight", biryani "sealed with dough", the "Bestseller" tags
- [ ] Confirm the cancellation and problem-with-order wording in `policies.html`
- [ ] Delivery area, delivery charge and minimum order
- [ ] A contact email for privacy requests, to add to `policies.html`

**Review**
- [ ] A lawyer reviews `policies.html` (privacy under the DPDP Act 2023, consumer and food-safety rules).
      The page was drafted by a developer, not a lawyer.

**Technical**
- [ ] Two-factor sign-in on the GitHub account and the domain registrar
- [ ] Custom domain set in GitHub Pages, with "Enforce HTTPS" on
- [ ] One real test order, end to end: cart, WhatsApp message, restaurant reply
- [ ] Accessibility check passes: every image described, every button and field labelled, text
      contrast at least 4.5:1, keyboard focus visible, zoom allowed, reduced motion respected
- [ ] No errors in the browser console on desktop and phone

**Sign-off**

| | Name | Date |
|---|---|---|
| Built by | | |
| Approved by (owner) | | |
