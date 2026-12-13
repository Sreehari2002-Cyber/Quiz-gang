# Build the Anki-based bank into the site repo. Usage: python3 build_bank.py [--new-chunk]
import json, glob, hashlib, io, os, re, sys, urllib.request, shutil
from PIL import Image
A = "/home/user/anki"; SITE = "/home/user/quiz-gang"; PF = "/mnt/project-files/quiz/anki"
q = json.load(open(f"{A}/queue.json")); san = json.load(open(f"{A}/decks.json"))
rows = {}
for f in sorted(glob.glob(f"{A}/rw/*.tsv")):
    for l in open(f, encoding="utf-8"):
        if not l.strip(): continue
        p = l.rstrip("\n").split("\t")
        assert len(p) == 5, (f, l)
        rows[int(p[0])] = p
chunks_f = f"{A}/chunks.json"
chunks = json.load(open(chunks_f)) if os.path.exists(chunks_f) else []
have = {i for c in chunks for i in c}
new = [i for i in sorted(rows) if i not in have]
# a dropped question keeps its slot (so everyone's order stays the same) and gets a fresh question
for c in chunks:
    for k, i in enumerate(c):
        if i not in rows and new:
            print("slot", i, "->", new[0]); c[k] = new.pop(0)
if new and ("--new-chunk" in sys.argv or not chunks):
    chunks.append(new)
json.dump(chunks, open(chunks_f, "w"))
order = [i for c in chunks for i in c]

def img_name(deckfile, fn): return hashlib.sha1(f"{deckfile}/{fn}".encode()).hexdigest()[:16] + ".webp"
def fetch_url(dst, url):
    if os.path.exists(dst): return True
    try:
        data = urllib.request.urlopen(url, timeout=60).read()
        im = Image.open(io.BytesIO(data)); im.seek(0); im = im.convert("RGB")
        im.thumbnail((800, 800)); im.save(dst, "WEBP", quality=68); return True
    except Exception as e:
        print("url fail", url[:80], e); return False

GEO = re.compile(r"\b(country|countries|river|city|cities|capital|island|islands|mountain|range|lake|desert|region|flag|sea|ocean|province|state|archipelago|peninsula|bay|gulf|strait|volcano|plateau|valley|town|village|border|continent|atoll|delta|canal|coast|map|located|where)\b", re.I)
PERSON = re.compile(r"^(who|whose)\b|\b(king|queen|emperor|empress|president|painter|author|poet|writer|physician|explorer|general|commander|minister|admiral|scientist|chemist|missionary|cartographer|architect|artist|singer|sultan|tsar|pharaoh|nobleman|ruler|leader|governor|viceroy|monk|saint|philosopher|historian|traveller|navigator|conqueror|dictator|prime minister)\b", re.I)
os.makedirs(f"{SITE}/data/img", exist_ok=True); os.makedirs(f"{SITE}/data/q", exist_ok=True)
out, used, dropped = [], set(), []
for i in order:
    p = rows.get(i)
    if p is None: out.append(None); continue
    _, qq, ans, alts, img = p
    it = q[i]; deckfile = san[it["deck"]]; imgs = []
    if img == "y":
        for fn in it["qi"]:
            nm = img_name(deckfile, fn); src = f"{A}/img/{nm}"
            if fn.startswith("http"): ok = fetch_url(src, fn)
            else: ok = os.path.exists(src)
            if ok: imgs.append(nm)
        if not imgs: dropped.append(i)
    al = [ans] + [a.strip() for a in alts.split(";") if a.strip()]
    if PERSON.search(qq):
        for a in list(al):
            w = a.split()
            if len(w) >= 2 and len(w[-1]) >= 4 and w[-1][0].isupper(): al.append(w[-1])
    kind = "year" if re.fullmatch(r"\d{3,4}( BC)?", ans) else "entity"
    if kind == "year": al = [ans]
    cat = "geography" if GEO.search(qq) else "history"
    out.append([qq, ans, list(dict.fromkeys(al)), kind, cat, 0, imgs])
    used.update(imgs)
for i in dropped: print("no image for", i)
SH = 500
shutil.rmtree(f"{SITE}/data/q"); os.makedirs(f"{SITE}/data/q")
for s in range(0, len(out), SH):
    json.dump(out[s:s+SH], open(f"{SITE}/data/q/{s//SH}.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
for nm in used:
    d = f"{SITE}/data/img/{nm}"
    if not os.path.exists(d): shutil.copy(f"{A}/img/{nm}", d)
for f in os.listdir(f"{SITE}/data/img"):
    if f not in used: os.remove(f"{SITE}/data/img/{f}")
ids, pos = [], 0
cids = []
for c in chunks:
    cids.append([k for k in range(pos, pos + len(c)) if out[k] is not None]); pos += len(c)
meta = {"n": sum(len(c) for c in cids), "shard": SH, "seed": "anki", "bank": 2, "chunks": cids}
json.dump(meta, open(f"{SITE}/data/meta.json", "w"), separators=(",", ":"))
from collections import Counter
sys.path.insert(0, "/home/user/quiz/gen")
def norm(s):
    import unicodedata
    s = unicodedata.normalize("NFKD", str(s)); s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = re.sub(r"&", " and ", s); s = re.sub(r"\(.*?\)", " ", s); s = re.sub(r"[^a-z0-9 ]+", " ", s); s = re.sub(r"\s+", " ", s).strip()
    return s[4:] if s.startswith("the ") else s
names = sorted({norm(a) for r in out if r for a in r[2] if r[3] != "year"} - {""})
json.dump(names, open(f"{SITE}/data/names.json", "w"), ensure_ascii=False)
print("questions", meta["n"], "chunks", [len(c) for c in cids], "images", len(used), "cats", Counter(r[4] for r in out if r))
# put the original Anki card wording back (see tools/orig/restore_orig.py)
os.system(f"python3 {os.path.dirname(os.path.abspath(__file__))}/orig/restore_orig.py {SITE} {A}/queue.json {chunks_f}")
