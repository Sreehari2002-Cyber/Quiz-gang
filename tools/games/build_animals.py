#!/usr/bin/env python3
"""Build data/games/animals.json + data/games/animals/*.webp.

animals.tsv: wikipedia title, name, alts (;), trivia.
Photo = the article's lead image, only if it is hosted on Wikimedia Commons
(free licence). Licence + author saved for the credit line.
Run from the repo root: python3 tools/games/build_animals.py
"""
import csv, io, json, os, re, sys, time, urllib.parse, urllib.request
from PIL import Image

UA = {"User-Agent": "MagellanQuizBuilder/1.0 (private quiz game; low volume)"}
OUT = "data/games/animals"
os.makedirs(OUT, exist_ok=True)

def get(url):
    for i in range(4):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40).read()
        except Exception as e:
            err = e; time.sleep(10 * (i + 1))
    raise err

def api(host, **q):
    q.update(format="json", formatversion="2")
    return json.loads(get(f"https://{host}/w/api.php?" + urllib.parse.urlencode(q)))

def strip(html):
    t = re.sub(r"<[^>]+>", "", html or "")
    return re.sub(r"\s+", " ", t).strip()[:80]

CACHE = os.environ.get("ANIMALS_CACHE", "/tmp/animals_meta.json")
cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {}

rows = [r for r in csv.reader(open("tools/games/animals.tsv"), delimiter="\t") if r and r[0]]
items = []
for title, name, alts, trivia in rows:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    try:
        if title in cache:
            fn, info = cache[title]
        else:
            pg = api("en.wikipedia.org", action="query", titles=title, prop="pageimages",
                     piprop="name", redirects=1)["query"]["pages"][0]
            fn = pg.get("pageimage")
            if not fn:
                print("NO IMAGE", title); continue
            ii = api("commons.wikimedia.org", action="query", titles="File:" + fn, prop="imageinfo",
                     iiprop="url|extmetadata", iiurlwidth=960,
                     iiextmetadatafilter="LicenseShortName|Artist")["query"]["pages"][0]
            if ii.get("missing") or "imageinfo" not in ii:
                print("NOT ON COMMONS", title, fn); continue
            info = ii["imageinfo"][0]
            cache[title] = [fn, info]
            json.dump(cache, open(CACHE, "w"))
            time.sleep(1.5)
        md = info.get("extmetadata", {})
        lic = md.get("LicenseShortName", {}).get("value", "")
        if not re.search(r"CC|Public domain|PD|GFDL|Attribution", lic, re.I):
            print("LICENCE?", title, lic); continue
        dest = f"{OUT}/{slug}.webp"
        if not os.path.exists(dest):
            # resized thumbnails are rate-limited for scripts, so take the original file and shrink it here
            # only Wikimedia's standard thumbnail widths are served (960 is one); the API gives that URL
            thumb = (info.get("thumburl") or info["url"]).replace("://thumb.wikimedia.org/", "://upload.wikimedia.org/").split("?")[0]
            im = Image.open(io.BytesIO(get(thumb)))
            im.draft("RGB", (1280, 1280))
            im = im.convert("RGB")
            im.thumbnail((640, 640))
            im.save(dest, "WEBP", quality=70, method=6)
            time.sleep(8)
        items.append({"n": name, "alts": [name] + [x for x in alts.split(";") if x],
                      "t": trivia, "img": f"{slug}.webp",
                      "cr": (strip(md.get("Artist", {}).get("value", "")) or "Wikimedia Commons") + ", " + lic,
                      "src": "https://commons.wikimedia.org/wiki/File:" + urllib.parse.quote(fn.replace(" ", "_"))})
        print("ok", name, lic, flush=True)
        json.dump({"items": items}, open("data/games/animals.json", "w"), ensure_ascii=False, separators=(",", ":"))
    except Exception as e:
        print("FAIL", title, e, flush=True)
json.dump({"items": items}, open("data/games/animals.json", "w"), ensure_ascii=False, separators=(",", ":"))
print(len(items), "animals")
