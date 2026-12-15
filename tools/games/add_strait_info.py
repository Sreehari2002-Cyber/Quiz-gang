"""Add 'between' (countries on each side) and 'links' (waters it joins) to data/games/straits.json from straits_info.tsv."""
import json, os
here = os.path.dirname(os.path.abspath(__file__)); site = os.path.join(here, "..", "..")
info = {}
for line in open(os.path.join(here, "straits_info.tsv"), encoding="utf-8"):
    if line.strip():
        n, b, l = line.rstrip("\n").split("\t"); info[n] = (b, l)
p = os.path.join(site, "data", "games", "straits.json"); j = json.load(open(p, encoding="utf-8"))
miss = [it["n"] for it in j["items"] if it["n"] not in info]
for it in j["items"]:
    if it["n"] in info: it["between"], it["links"] = info[it["n"]]
json.dump(j, open(p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("straits info added; missing:", miss)
