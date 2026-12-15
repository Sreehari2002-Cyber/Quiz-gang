"""Add 'between' (countries on each side) and 'links' (waters it joins) to data/games/straits.json from straits_info.tsv,
and 'borders' (bordering countries) to data/games/seas.json from seas_info.tsv."""
import json, os
here = os.path.dirname(os.path.abspath(__file__)); site = os.path.join(here, "..", "..")
def read(f):
    return {r[0]: r[1:] for r in (l.rstrip("\n").split("\t") for l in open(os.path.join(here, f), encoding="utf-8") if l.strip())}
for game, tsv, keys in (("straits", "straits_info.tsv", ("between", "links")), ("seas", "seas_info.tsv", ("borders",))):
    info = read(tsv)
    p = os.path.join(site, "data", "games", game + ".json"); j = json.load(open(p, encoding="utf-8"))
    for it in j["items"]:
        if it["n"] in info: it.update(zip(keys, info[it["n"]]))
    json.dump(j, open(p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(game, "info added; missing:", [it["n"] for it in j["items"] if it["n"] not in info])
