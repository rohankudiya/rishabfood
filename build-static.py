"""Make the site readable without JavaScript, for search engines and AI assistants. Run after editing data/*.json:

    cd prototype
    python build-static.py

It does three things, all from the same data files the page uses:
1. Renders the page in headless Edge and copies what the page script draws (menu, biryani-by-the-kilo, contact
   list, menu note, photo credits) into index.html. The script still redraws these on load, from the same data
   and with the same markup, so visitors see no change. Bots that don't run JavaScript now see them too.
2. Writes the restaurant's details as schema.org data (JSON-LD) into index.html's <head>.
3. Writes llms.txt: a plain-text summary and the full menu, for AI assistants.
"""
import http.server
import json
import re
import shutil
import socketserver
import subprocess
import sys
import threading
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LIVE = "https://rohankudiya.github.io/rishabfood/"  # change to the client's domain once it is set up
PRERENDER = ["data-menu-tabs", "data-menu-body", "data-kilo", "data-visit-list",
             "data-menu-note", "data-foot-note", "data-credits"]
EDGE = [Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
        Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe")]


def find_browser() -> str:
    for p in EDGE:
        if p.exists():
            return str(p)
    for name in ("msedge", "chrome", "chromium", "google-chrome"):
        if shutil.which(name):
            return shutil.which(name)
    sys.exit("Needs Microsoft Edge or Chrome to render the page.")


def element_span(html: str, attr: str):
    """(start, end) of the inner HTML of the first element carrying `attr`, by counting nested tags of its name."""
    m = re.search(r"<(\w+)\b[^>]*\s" + re.escape(attr) + r"(?=[\s=>])[^>]*>", html)
    if not m:
        sys.exit(f"no element with {attr}")
    tag, start, depth, i = m.group(1), m.end(), 1, m.end()
    pat = re.compile(rf"<(/?){tag}\b[^>]*>", re.I)
    while depth:
        t = pat.search(html, i)
        if not t:
            sys.exit(f"unclosed <{tag} {attr}>")
        depth += -1 if t.group(1) else 1
        i = t.end()
    return start, t.start()


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def render_dom(browser: str) -> str:
    handler = partial(QuietHandler, directory=str(ROOT))
    with socketserver.TCPServer(("127.0.0.1", 0), handler) as srv:
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"
        profile = ROOT / ".offline-cache" / "edge-prerender"
        out = subprocess.run([browser, "--headless=new", "--disable-gpu", "--disable-3d-apis", "--no-first-run",
                              f"--user-data-dir={profile}", "--virtual-time-budget=15000", "--dump-dom", url],
                             capture_output=True, text=True, encoding="utf-8", timeout=120)
        srv.shutdown()
    if "data-msec=" not in out.stdout:
        sys.exit("the page did not render its menu in headless mode:\n" + out.stderr[-2000:])
    return out.stdout


def prices(d):
    """[(label, price)] for a dish; price is a number or a string such as 'MRP'."""
    return [(p["label"], p["price"]) for p in d["prices"]] if d.get("prices") else [("", d["price"])]


def jsonld(site, menu) -> dict:
    nums = [p for s in menu["sections"] for g in s["groups"] for d in g["items"] for _, p in prices(d)
            if isinstance(p, (int, float))]
    sections = []
    for s in menu["sections"]:
        items = []
        for g in s["groups"]:
            for d in g["items"]:
                item = {"@type": "MenuItem", "name": d["name"], "description": d["desc"]}
                offers = [{"@type": "Offer", "price": p, "priceCurrency": "INR", **({"name": label} if label else {})}
                          for label, p in prices(d) if isinstance(p, (int, float))]
                if offers:
                    item["offers"] = offers if len(offers) > 1 else offers[0]
                if d.get("veg"):
                    item["suitableForDiet"] = "https://schema.org/VegetarianDiet"
                items.append(item)
        sections.append({"@type": "MenuSection", "name": s["name"], "description": s["intro"], "hasMenuItem": items})

    data = {
        "@context": "https://schema.org",
        "@type": "Restaurant",
        "name": site["name"],
        "alternateName": site["nameHi"],
        "url": LIVE,
        "logo": LIVE + "assets/logo-mark.svg",
        "description": "Charcoal tandoor, Indo-Chinese wok, shawarma spit and dum biryani, cooked to order. "
                       "Dine in, or order on WhatsApp for takeaway or delivery.",
        "servesCuisine": site["cuisines"],
        "priceRange": f"₹{min(nums)}–₹{max(nums)}",
        "currenciesAccepted": "INR",
        "paymentAccepted": "Cash, UPI",
        "hasMenu": {"@type": "Menu", "name": "Rishab Food menu", "url": LIVE + "#menu", "hasMenuSection": sections},
    }
    if site.get("phone"):
        data["telephone"] = [site["phone"], site["phone2"]] if site.get("phone2") else site["phone"]
    address = {"@type": "PostalAddress", "addressLocality": "Mumbai", "addressRegion": "Maharashtra",
               "addressCountry": "IN"}
    if site.get("address"):
        address["streetAddress"] = site["address"]
        pin = re.search(r"\b\d{6}\b", site["address"])
        if pin:
            address["postalCode"] = pin.group(0)
    data["address"] = address
    geo = re.search(r"destination=(-?[\d.]+),(-?[\d.]+)", site.get("mapsUrl", ""))
    if geo:
        data["geo"] = {"@type": "GeoCoordinates", "latitude": float(geo.group(1)), "longitude": float(geo.group(2))}
    if site.get("mapsUrl"):
        data["hasMap"] = site["mapsUrl"]
    if site.get("instagram"):
        data["sameAs"] = [f"https://www.instagram.com/{site['instagram']}/"]
    return data


def llms_txt(site, menu) -> str:
    def price(d):
        out = []
        for label, p in prices(d):
            v = f"₹{p:,}" if isinstance(p, (int, float)) else str(p)
            out.append(f"{label} {v}" if label else v)
        return " / ".join(out)

    L = [f"# {site['name']} ({site['nameHi']})", "",
         f"> {site['name']} is a restaurant kitchen in Mumbai, India, cooking {', '.join(site['cuisines'][:-1])} "
         f"and {site['cuisines'][-1]} food to order: a charcoal tandoor, an Indo-Chinese wok, a shawarma spit "
         "and sealed dum biryani pots. Dine in, or order on WhatsApp for takeaway or delivery; pay by UPI or cash.", "",
         "## Contact and ordering", ""]
    if site.get("address"):
        L.append(f"- Location: {site['address']}")
    if site.get("mapsUrl"):
        L.append(f"- Directions: {site['mapsUrl']}")
    if site.get("hours"):
        L.append(f"- Opening hours: {site['hours']}")
    if site.get("service"):
        L.append(f"- Service: {site['service']}. Free home delivery, only in {site['delivery']['area']}, minimum order ₹{site['delivery']['minOrder']}")
    if site.get("phone"):
        L.append(f"- Phone: {site['phone']}" + (f", {site['phone2']}" if site.get("phone2") else ""))
    if site.get("whatsapp"):
        L.append(f"- WhatsApp orders: {site['whatsapp']} (the website builds the order message: {LIVE}#menu)")
    if site.get("instagram"):
        L.append(f"- Instagram: https://www.instagram.com/{site['instagram']}/")
    L += [f"- Website: {LIVE}", f"- Privacy and ordering terms: {LIVE}policies.html", "",
          f"## Menu", "", f"{menu['note']}. Vegetarian dishes are marked (veg).", ""]
    for s in menu["sections"]:
        L += [f"### {s['name']}", "", s["intro"], ""]
        for g in s["groups"]:
            L.append(f"{g['name']}:")
            for d in g["items"]:
                L.append(f"- {d['name']}{' (veg)' if d.get('veg') else ''}: {price(d)}. {d['desc']}")
            L.append("")
        if s.get("byKilo"):
            L.append("Biryani by the kilo (order a day ahead): " +
                     ", ".join(f"{k['label']} ₹{k['price']:,} per kg" for k in s["byKilo"]) + ".")
            L.append("")
        if s.get("footnote"):
            L += [s["footnote"], ""]
    return "\n".join(L).rstrip() + "\n"


def main():
    site = json.loads((ROOT / "data" / "site.json").read_text(encoding="utf-8"))
    menu = json.loads((ROOT / "data" / "menu.json").read_text(encoding="utf-8"))

    dom = render_dom(find_browser())
    path = ROOT / "index.html"
    html = path.read_text(encoding="utf-8")
    for attr in PRERENDER:
        a, b = element_span(dom, attr)
        # drop inline styles: they are the scroll animation's live state (the kilo tiles start invisible),
        # which the page script sets again on every frame
        inner = re.sub(r'\sstyle="[^"]*"', "", dom[a:b])
        s, e = element_span(html, attr)
        html = html[:s] + inner + html[e:]

    ld = json.dumps(jsonld(site, menu), ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    block = f'<script type="application/ld+json" id="restaurant-data">{ld}</script>'
    if 'id="restaurant-data"' in html:
        html = re.sub(r'<script type="application/ld\+json" id="restaurant-data">.*?</script>', lambda _: block,
                      html, count=1, flags=re.S)
    else:
        html = html.replace("</head>", f"  {block}\n</head>", 1)
    path.write_text(html, encoding="utf-8", newline="\n")

    (ROOT / "llms.txt").write_text(llms_txt(site, menu), encoding="utf-8", newline="\n")
    dishes = sum(len(g["items"]) for s in menu["sections"] for g in s["groups"])
    print(f"index.html: {len(PRERENDER)} blocks written ({dishes} dishes), restaurant data {len(ld) // 1024} KB")
    print(f"llms.txt: {(ROOT / 'llms.txt').stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
