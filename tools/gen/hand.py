import json, os, glob, sys
ROOT = os.path.join(os.path.dirname(__file__), "..")
out, bad = [], 0
for f in sorted(glob.glob(os.path.join(ROOT, "hand", "*.tsv"))):
    cat = "geography" if os.path.basename(f).startswith("geo") else "history"
    for ln, line in enumerate(open(f, encoding="utf-8"), 1):
        line = line.rstrip("\n")
        if not line.strip(): continue
        parts = line.split("\t")
        if len(parts) != 4: print("BAD", f, ln, parts); bad += 1; continue
        q, a, alts, d = parts
        kind = "year" if d.startswith("y") else "entity"
        d = int(d.lstrip("y"))
        al = [a] + [x.strip() for x in alts.split(";") if x.strip()]
        out.append({"t": "hand", "c": cat, "q": q, "a": a, "alts": al, "k": kind, "d": d})
os.makedirs(os.path.join(ROOT, "out"), exist_ok=True)
json.dump(out, open(os.path.join(ROOT, "out", "handwritten.json"), "w"), ensure_ascii=False)
print(len(out), "hand-written,", bad, "bad lines")
