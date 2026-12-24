"""data/games/hitchcock.json from tools/games/hitchcock.tsv: the 44 sound features Hitchcock directed
(title, year, lead actors, story in our own words, his cameo if there is an undisputed one). Checked against
Wikipedia. Left out: silent films, shorts, Mary (the German version of Murder!) and Elstree Calling (he only
directed parts of it). Usage: build_hitchcock.py SITE"""
import json, sys, os, re
SITE = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
STOP = set("the a an of and in to on for from with at by who too".split())
ALTS = {"The 39 Steps": ["39 Steps", "39 Step", "Thirty-Nine Steps"], "Number Seventeen": ["Number 17", "No 17", "No. Seventeen"],
    "Juno and the Paycock": ["Juno and Paycock", "Juno and the Peacock"], "Rich and Strange": ["East of Shanghai"],
    "Waltzes from Vienna": ["Strauss' Great Waltz", "The Strauss Waltz"], "Sabotage": ["The Woman Alone", "A Woman Alone"],
    "Young and Innocent": ["The Girl Was Young"], "Mr. & Mrs. Smith": ["Mr and Mrs Smith", "Mister and Missus Smith"],
    "To Catch a Thief": ["Catch a Thief"], "Strangers on a Train": ["Strangers on the Train"]}
OSCARS = {("Rebecca", 1940): ["Best Picture", "Best Cinematography (Black-and-White): George Barnes"],
    ("Suspicion", 1941): ["Best Actress: Joan Fontaine"], ("Spellbound", 1945): ["Best Original Score: Miklós Rózsa"],
    ("To Catch a Thief", 1955): ["Best Cinematography (Color): Robert Burks"],
    ("The Man Who Knew Too Much", 1956): ["Best Original Song: Que Sera, Sera, by Jay Livingston and Ray Evans"]}
words = lambda t: {w for w in re.findall(r"[a-z0-9]+", t.lower()) if w not in STOP}
items = []
for line in open(os.path.join(here, "hitchcock.tsv"), encoding="utf-8"):
    if not line.strip(): continue
    n, y, c, p, cameo = line.rstrip("\n").split("\t")
    leak = words(n) & words(p)
    if leak: print("title word in story:", n, leak)
    it = {"n": n, "y": int(y), "c": c.split(", "), "p": p, "alts": [n] + ALTS.get(n, [])}
    if cameo: it["cameo"] = cameo
    if (n, int(y)) in OSCARS: it["ow"] = OSCARS[n, int(y)]
    items.append(it)
assert len(items) == 44 and len({(x["n"], x["y"]) for x in items}) == 44
assert sum("ow" in x for x in items) == len(OSCARS)
json.dump({"items": items}, open(os.path.join(SITE, "data/games/hitchcock.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("hitchcock", len(items))
