"""Pack generated + hand-written questions into site/data."""
import json, os, random, re, sys, unicodedata
sys.path.insert(0, os.path.dirname(__file__))
from build import norm

ROOT = os.path.join(os.path.dirname(__file__), "..")
SHARD = 500
MIN_SL = 17


def main(limit=None):
    g = os.path.join(ROOT, "out", "generated.json")
    qs = json.load(open(g)) if os.path.exists(g) else []
    qs = [q for q in qs if q.get("sl", 99) >= MIN_SL]
    hw = os.path.join(ROOT, "out", "handwritten.json")
    if os.path.exists(hw):
        qs += json.load(open(hw))
    seen, uniq = set(), []
    for q in qs:
        k = norm(q["q"])
        if k in seen: continue
        seen.add(k); uniq.append(q)
    random.Random(42).shuffle(uniq)
    if limit: uniq = uniq[:limit]
    out = os.path.join(ROOT, "site", "data")
    os.makedirs(os.path.join(out, "q"), exist_ok=True)
    for f in os.listdir(os.path.join(out, "q")):
        os.remove(os.path.join(out, "q", f))
    names = set()
    for i in range(0, len(uniq), SHARD):
        rows = [[q["q"], q["a"], q["alts"], q["k"], q["c"], q["d"]] for q in uniq[i:i + SHARD]]
        json.dump(rows, open(os.path.join(out, "q", f"{i // SHARD}.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    for q in uniq:
        if q["k"] != "year":
            names.update(n for n in (norm(a) for a in q["alts"]) if len(n) >= 4)
    json.dump(sorted(names), open(os.path.join(out, "names.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    byd = {1: [], 2: [], 3: []}
    for i, q in enumerate(uniq): byd[q["d"]].append(i)
    json.dump({"n": len(uniq), "shard": SHARD, "seed": "v1", "easy": byd[1], "medium": byd[2], "hard": byd[3]}, open(os.path.join(out, "meta.json"), "w"))
    print("packed", len(uniq), "questions,", len(names), "names")


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else None)
