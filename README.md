# Rishab Food website prototype

The concept is **four fires, one kitchen**. The page is built around a 3D kitchen that plays as you scroll (and plays backwards when you scroll up):

1. **Hero.** A clay tandoor with live fire. Scrolling down tips the camera over the mouth of the oven.
2. **The four fires** take up four screens and stay pinned while you scroll. The 3D object changes as you go: tandoor, then wok (with tossing food and flames), then shawarma spit (turning in front of the heater), then sealed dum handi (with steam). Each has its own copy, signature dishes and a photo card that turns in 3D.
3. **Biryani by the kilo.** The price tiles tip up in 3D as the section scrolls in.
4. **Menu.** The full menu is loaded from `data/menu.json`. It has search, a Veg / Non-veg filter, section tabs, and a slight bend when you scroll fast.
5. **Kitchen gallery.** A 3D tunnel of photos that you fly through as you scroll.
6. **Visit.** The tandoor returns behind a frosted contact card. On phones there is also a Call / WhatsApp / Menu bar at the bottom.

## Run it

```
python -m http.server 5173 --bind 127.0.0.1 --directory prototype
```

Then open http://localhost:5173. Add `?debug` to the address to expose the 3D scene as `window.__kitchen`.

Three.js, Lenis and the fonts are served from this folder (`assets/vendor`, `assets/fonts`); only the stand-in photos need an internet connection. See SECURITY.md before changing what the page loads.

## After editing `data/`: readable without JavaScript

```
cd prototype
python build-static.py
```

The page draws the menu, the contact list and the credits with JavaScript, which many AI assistants and some search bots never run. This script renders the page in headless Edge and writes that same markup into `index.html`, adds the restaurant's details for Google and AI as schema.org data, and writes `llms.txt` (a plain-text summary with the full menu). Visitors see no difference: the page script redraws the same markup on load. Run it from PowerShell or a normal terminal, and commit `index.html` and `llms.txt` with the data change. If you forget, visitors still see the new data, but bots see the old copy.

## Offline demo (one file, no internet)

```
cd prototype
npm install              # once
python build-offline.py
```

This writes `../Demo/Rishab Food - Website Demo.html` (about 4 MB) and a `.zip` of it. Everything is embedded in that single file: the JS bundle, the CSS, the fonts, the logos, the data and the photos. Double-click it to open it in Chrome or Edge. It works with no server and no internet. Rebuild after any change to `data/`, `styles.css` or `js/`. The first build downloads the photos and fonts into `.offline-cache/`; later builds reuse them.

## Content is data

All content comes from the files in `data/`:

| File | Holds | Status |
|---|---|---|
| `data/menu.json` | Every dish, its price and its veg or non-veg mark, taken from the v2 A4 menu | Done |
| `data/site.json` | Address, phone, WhatsApp, hours, Maps link, Instagram, FSSAI number | **Empty.** It shows dashed "Add …" placeholders, and the Call and WhatsApp buttons link to the Visit section until it is filled in |
| `data/photos.json` | Photos | **Stand-ins** from Wikimedia Commons, credited in the footer. Swap them for the client's own photos |

Because the content is already separate from the page, the dynamic version can serve these same JSON shapes from an API or a CMS, and the client can then edit the menu, prices and photos from an admin panel.
