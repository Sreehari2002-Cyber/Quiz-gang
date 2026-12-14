#!/usr/bin/env python3
"""Build data/games/nhl.json and nfl.json from the logos that fetch_logos.py saved.

Every logo is saved twice as webp: <key>.webp (as it is, shown with the answer) and
<key>-q.webp (the question), where the boxes in logo_masks.tsv cover any lettering that
gives the team away. logo_masks.tsv: key, boxes as "x0 y0 x1 y1" fractions of the
width/height, separated by ";". Run from the repo root: python3 tools/games/build_logos.py
"""
import csv, json, os, re
from PIL import Image, ImageDraw

RAW, OUT = "data/games/logos/raw", "data/games/logos"
masks = {r[0]: r[1] for r in csv.reader(open("tools/games/logo_masks.tsv"), delimiter="\t") if r and not r[0].startswith("#")}
for league in ("nhl", "nfl"):
    items = []
    for title, name, alts, story in csv.reader(open(f"tools/games/{league}.tsv"), delimiter="\t"):
        key = f"{league}-" + re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        src = f"{RAW}/{key}.png"
        if not os.path.exists(src):
            print("missing", key); continue
        im = Image.open(src).convert("RGBA")
        im.thumbnail((420, 420))
        im.save(f"{OUT}/{key}.webp", "WEBP", quality=88, method=6)
        q = f"{key}.webp"
        if masks.get(key):
            m = im.copy(); d = ImageDraw.Draw(m); w, h = m.size
            for box in masks[key].split(";"):
                x0, y0, x1, y1 = map(float, box.split())
                d.rounded_rectangle([x0 * w, y0 * h, x1 * w, y1 * h], radius=max(4, int(min(w, h) * .02)), fill=(150, 150, 150, 255))
            m.save(f"{OUT}/{key}-q.webp", "WEBP", quality=88, method=6)
            q = f"{key}-q.webp"
        items.append({"n": name, "alts": [name] + [a for a in alts.split(";") if a], "t": story, "img": f"{key}.webp", "q": q})
    json.dump({"items": items}, open(f"data/games/{league}.json", "w"), ensure_ascii=False, separators=(",", ":"))
    print(league, len(items))
