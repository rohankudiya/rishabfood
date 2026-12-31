"""Build the offline demo: ONE self-contained HTML file that opens by double-click, no internet, no server.

    cd prototype
    npm install            # once: three, lenis, esbuild
    python build-offline.py

Everything is embedded: the bundled JS (three.js, Lenis, page code), CSS, fonts, logo SVGs, menu/site data
and the stand-in photos (downloaded once into .offline-cache/ and recompressed).
Output: ../Demo/Rishab Food - Website Demo.html and a .zip of it.
"""
import base64
import io
import json
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / ".offline-cache"
OUT_DIR = ROOT.parent / "Demo"
OUT_NAME = "Rishab Food - Website Demo"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
FONTS_CSS = "https://fonts.googleapis.com/css2?family=Gloock&family=Mukta:wght@400;500;600;700&family=Rozha+One&display=swap"
LIVE = "https://rohankudiya.github.io/rishabfood/"
KEEP_SUBSETS =("devanagari", "latin-ext", "latin")  # drops vietnamese / cyrillic etc.


# Wikimedia asks automated clients for an honest, descriptive User-Agent and a gentle pace.
WIKI_UA = "OfflineDemoBuilder/1.0 (static site prototype build; python-urllib)"


def get(url: str) -> bytes:
    wiki = "wikimedia.org" in url
    for attempt in range(5):
        req = urllib.request.Request(url, headers={"User-Agent": WIKI_UA if wiki else UA})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            if wiki:
                time.sleep(1.5)
            return data
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 4:
                raise
            wait = 10 * (attempt + 1)
            print(f"  rate-limited, waiting {wait}s")
            time.sleep(wait)


def data_uri(mime: str, raw: bytes) -> str:
    return f"data:{mime};base64,{base64.b64encode(raw).decode()}"


def fonts_css() -> str:
    """Google Fonts CSS with every kept woff2 inlined."""
    css_file = CACHE / "fonts.css"
    if not css_file.exists():
        css_file.write_text(get(FONTS_CSS).decode("utf-8"), encoding="utf-8")
    css = css_file.read_text(encoding="utf-8")
    out = []
    for comment, block in re.findall(r"/\*\s*([\w-]+)\s*\*/\s*(@font-face\s*{[^}]*})", css):
        if comment not in KEEP_SUBSETS:
            continue
        url = re.search(r"url\((https://[^)]+\.woff2)\)", block).group(1)
        f = CACHE / "fonts" / Path(urllib.parse.urlparse(url).path).name
        if not f.exists():
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(get(url))
        out.append(block.replace(url, data_uri("font/woff2", f.read_bytes())))
    print(f"fonts: {len(out)} faces")
    return "\n".join(out)


def photos() -> list:
    """Stand-in photos, downloaded once, resized to 960px and recompressed, as data URIs."""
    data = json.loads((ROOT / "data" / "photos.json").read_text(encoding="utf-8"))["photos"]
    (CACHE / "photos").mkdir(parents=True, exist_ok=True)
    total = 0
    for p in data:
        f = CACHE / "photos" / f"{p['id']}.jpg"
        if not f.exists():
            url = "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(p["file"]) + "?width=1200"
            img = Image.open(io.BytesIO(get(url))).convert("RGB")
            img.thumbnail((960, 960))
            img.save(f, "JPEG", quality=76, optimize=True, progressive=True)
        raw = f.read_bytes()
        total += len(raw)
        p["src"] = data_uri("image/jpeg", raw)
    print(f"photos: {len(data)} ({total // 1024} KB)")
    return data


def bundle_js() -> str:
    esbuild = ROOT / "node_modules" / ".bin" / ("esbuild.cmd" if sys.platform == "win32" else "esbuild")
    out = CACHE / "bundle.js"
    subprocess.run([str(esbuild), "js/main.js", "--bundle", "--format=iife", "--minify",
                    "--target=es2020", f"--outfile={out}", "--log-level=warning"], cwd=ROOT, check=True)
    js = out.read_text(encoding="utf-8")
    print(f"js: {len(js) // 1024} KB")
    js = js.replace("policies.html", f"{LIVE}policies.html")
    return js.replace("</script", "<\\/script")


def main():
    CACHE.mkdir(exist_ok=True)
    svg = lambda name: data_uri("image/svg+xml", (ROOT / "assets" / name).read_bytes())
    mark, wordmark = svg("logo-mark.svg"), svg("wordmark-dev.svg")

    css = "\n".join([
        fonts_css(),
        (ROOT / "node_modules" / "lenis" / "dist" / "lenis.css").read_text(encoding="utf-8"),
        (ROOT / "styles.css").read_text(encoding="utf-8").replace("url(assets/logo-mark.svg)", f'url("{mark}")'),
    ])
    data = {
        "menu": json.loads((ROOT / "data" / "menu.json").read_text(encoding="utf-8")),
        "site": json.loads((ROOT / "data" / "site.json").read_text(encoding="utf-8")),
        "photos": photos(),
    }
    js = bundle_js()

    html = (ROOT / "index.html").read_text(encoding="utf-8")
    # drop everything that reaches the network
    html = re.sub(r'\s*<link rel="preconnect"[^>]*>', "", html)
    html = re.sub(r'\s*<link href="https://fonts\.googleapis[^>]*>', "", html)
    html = re.sub(r'\s*<link rel="stylesheet" href="https://cdn[^>]*>', "", html)
    html = re.sub(r'\s*<link rel="stylesheet" href="assets/(?:fonts|vendor)/[^>]*>', "", html)  # inlined below
    # the page's security policy only allows its own script files, which this one file inlines
    html = re.sub(r'\s*<!-- Security:.*?-->\s*<meta http-equiv="Content-Security-Policy"[^>]*>', "", html, flags=re.S)
    html = html.replace('href="policies.html', f'href="{LIVE}policies.html')  # the demo is one file: use the live page
    html = re.sub(r'\s*<script type="importmap">.*?</script>', "", html, flags=re.S)
    html = re.sub(r'\s*<script type="module" src="js/main\.js"></script>', "", html)
    html = html.replace('<link rel="stylesheet" href="styles.css">', f"<style>\n{css}\n</style>")
    html = html.replace('href="assets/logo-mark.svg"', f'href="{mark}"')
    html = html.replace('src="assets/wordmark-dev.svg"', f'src="{wordmark}"')
    leftovers = re.findall(r'(?:src|href)="(?!data:|#|https://|tel:)([^"]+)"', html)  # checked before the scripts go in
    if leftovers:
        sys.exit(f"still linking to external files: {leftovers}")

    payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    html = html.replace("</body>", f"<script>window.__OFFLINE_DATA__ = {payload};</script>\n<script>\n{js}\n</script>\n</body>")

    OUT_DIR.mkdir(exist_ok=True)
    out = OUT_DIR / f"{OUT_NAME}.html"
    out.write_text(html, encoding="utf-8")
    with zipfile.ZipFile(OUT_DIR / f"{OUT_NAME}.zip", "w", zipfile.ZIP_DEFLATED) as z:
        z.write(out, out.name)
    print(f"built {out} ({out.stat().st_size // 1024} KB) + zip")


if __name__ == "__main__":
    main()
