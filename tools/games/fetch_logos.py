#!/usr/bin/env python3
"""Download each team's current logo (the lead image of its Wikipedia article)
into data/games/logos/raw/<league>-<slug>.png, 480px, transparent background.
Masks and the game files are made afterwards by build_logos.py.
Run from the repo root: python3 tools/games/fetch_logos.py
"""
import csv, io, json, os, re, time, urllib.parse, urllib.request
from PIL import Image

UA = {"User-Agent": "MagellanQuizBuilder/1.0 (private quiz game; low volume)"}
OUT = "data/games/logos/raw"
os.makedirs(OUT, exist_ok=True)

def get(url):
    for i in range(5):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40).read()
        except Exception as e:
            err = e; time.sleep(10 * (i + 1))
    raise err

def api(**q):
    q.update(format="json", formatversion="2")
    return json.loads(get("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(q)))

for league in ("nhl", "nfl"):
    for title, name, *_ in csv.reader(open(f"tools/games/{league}.tsv"), delimiter="\t"):
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        dest = f"{OUT}/{league}-{slug}.png"
        if os.path.exists(dest):
            continue
        try:
            # team logos are non-free, so they aren't "page images": read the infobox's logo field instead
            pg = api(action="query", titles=title, prop="revisions", rvprop="content", rvslots="main",
                     rvsection=0, redirects=1)["query"]["pages"][0]
            text = pg["revisions"][0]["slots"]["main"]["content"]
            m = re.search(r"\|\s*(?:team_)?logo\s*=\s*(?:\[\[)?(?:File:|Image:)?\s*([^|\]\n{}=]+?\.(?:svg|png|jpg|gif))", text, re.I)
            if m:
                fn = m.group(1).strip()
            else:
                # fall back to the files used on the page: the one with "logo" and most of the team's words
                imgs = api(action="parse", page=title, prop="images", redirects=1)["parse"]["images"]
                words = [w.lower() for w in name.split()]
                cands = [f for f in imgs if "logo" in f.lower() and not re.search(r"wordmark|alternate|alt|uniform|helmet|NHL_|NFL_", f, re.I)]
                fn = max(cands, key=lambda f: sum(w in f.lower() for w in words)).replace("_", " ")
                print("  from page images:", fn, flush=True)
            ii = api(action="query", titles="File:" + fn, prop="imageinfo", iiprop="url", iiurlwidth=500)["query"]["pages"][0]["imageinfo"][0]
            im = Image.open(io.BytesIO(get((ii.get("thumburl") or ii["url"]).replace("://thumb.wikimedia.org/", "://upload.wikimedia.org/").split("?")[0]))).convert("RGBA")
            im.thumbnail((480, 480))
            im.save(dest)
            print("ok", league, name, fn, flush=True)
            time.sleep(1)
        except Exception as e:
            print("FAIL", league, name, e, flush=True)
