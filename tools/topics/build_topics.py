# Build data/topics/<key>.json for the weekday topics from the Anki candidates (text-only cards first).
# Question = card front with mechanical cleanup only (user: "No need to edit the question text").
# Answer = first part of the card's back; every short part is accepted; full back kept for review.
import json, gzip, re, random, sys, unicodedata, os
SITE = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 400
sys.path.insert(0, f"{SITE}/tools/orig")
src = open(f"{SITE}/tools/orig/restore_orig.py", encoding="utf-8").read()
ns = {"re": re}; exec(src[src.index("DROP = "):src.index("def n(s)")], ns); clean = ns["clean"]
LABEL = {"ent": "Entertainment", "art": "Art & Culture", "sci": "Science & Social Sciences", "biz": "Business & Technology",
         "lit": "Literature & Travel", "spo": "Sports & Games"}
T = json.load(open("/home/user/anki/topics/topic_ids.json"))
want = {i: k for k, v in T.items() for i in v}
VIS = re.compile(r"\b(pic|pics|picture|pictures|image|images|photo|photos|shown|show(n)? here|seen here|visual|video|audio|clip|listen|watch|identify (this|these|the person|him|her)|this (person|man|woman|lady|gentleman|logo|building|place|painting|image|map)|these (people|logos|images)|above|below|slide|connect|connection|X and Y|ID X|fill in the blanks?|FITB|in the (picture|photo|image)|depicted|pictured)\b", re.I)
BAD_A = re.compile(r"answer not|not in (the )?(source|quiz)|no answer|^\W*$|\?\s*$", re.I)
PERSON_Q = re.compile(r"\b(who|whom|whose|which (person|man|woman|writer|author|actor|actress|director|player|cricketer|scientist|artist|painter|poet|singer|composer|king|queen|leader)|name (him|her|this person))\b", re.I)
def norm(s): s = unicodedata.normalize("NFKD", s).lower(); return re.sub(r"[^a-z0-9]", "", s)
def parts(a):
    a = re.sub(r"\[[^\]]*\]", " ", a.replace("\r", ""))
    out = []
    for p in re.split(r";|·|\n|\||\s/\s|\bOR\b|\bor\b|,\s*(?:accept|also)\b", a):
        p = re.sub(r"\(.*?\)", " ", p); p = re.sub(r"^\s*(?:accept(?:ed)?|also|ans(?:wer)?)\s*[:\-]?\s*", "", p, flags=re.I)
        p = re.sub(r"\s+", " ", p).strip(" .,:;-–\"'“”‘’*")
        p = re.sub(r"^[XYZAB]\s*[=:\-–—]\s*", "", p)
        p = re.sub(r"^(?:the (?:film|movie|song|book|answer|word|term|person|company|brand) is|it is|it was|this is)\s+", "", p, flags=re.I)
        if p and 1 <= len(p) <= 45 and len(p.split()) <= 5 and not re.search(r"\b(as well|accept|because|which|was|were|is|are)\b", p, re.I) and not BAD_A.search(p): out.append(p)
    return list(dict.fromkeys(out))
import hashlib
DECKF = {re.sub(r"_+", "_", k): v for k, v in json.load(open("/home/user/anki/decks.json")).items()}
HAVE = set(os.listdir("/home/user/anki/img"))
def imgname(x, fn): return hashlib.sha1(f"{DECKF[re.sub(r"_+", "_", x['deck'])]}/{fn}".encode()).hexdigest()[:16] + ".webp"
WANT_MODE = len(sys.argv) > 3 and sys.argv[3] == "want"; want_ids = {k: [] for k in LABEL}
rows = {k: [] for k in LABEL}; seen = set()
for l in gzip.open("/home/user/anki/candidates.jsonl.gz", "rt"):
    x = json.loads(l); k = want.get(x["id"])
    if not k: continue
    qi = [f for f in (x.get("qi") or []) if not f.startswith("http")]
    if len(qi) != len(x.get("qi") or []) or len(qi) > 2: continue
    imgs = [imgname(x, f) for f in qi]
    if qi and not all(i in HAVE for i in imgs):
        if WANT_MODE: want_ids[k].append(x["id"])
        continue
    q = clean(x["q"])
    q = re.sub(r"^(?:art\s*&\s*culture|culture|world|sciences|history|geography|film\s*&\s*tv|sports?|science|entertainment|business|literature|lit|tech|music|movies?)\b[\s:.-]+(?=[A-Z])", "", q, flags=re.I)
    q = re.sub(r"^\d{1,4}\s*[.)]\s*", "", q)
    if not imgs and len(q) < 110 and re.search(r"\b(this|these)\b", q, re.I): continue
    if re.search(r"\bround\b|\bQ\d|\.\.\.\s*…|… …", q): continue
    if len(q) < (8 if imgs else 25) or len(q) > 700 or (VIS.search(q) and not imgs) or BAD_A.search(x["a"]) or "<" in q: continue
    ps = parts(x["a"])
    if not ps: continue
    key = norm(ps[0])[:30] + "|" + norm(q)[:40]
    if key in seen: continue
    seen.add(key)
    alts = list(ps)
    if PERSON_Q.search(q):
        for p in ps:
            w = p.split()
            if 2 <= len(w) <= 4 and all(t[:1].isupper() for t in w) and len(w[-1]) > 3: alts.append(w[-1])
    kind = "year" if re.fullmatch(r"\d{3,4}", ps[0]) else "entity"
    full = re.sub(r"\s+", " ", re.sub(r"\s*\n\s*", " · ", x["a"].strip())).strip(" ·")
    if len(full) > 260: full = full[:257].rsplit(" ", 1)[0] + "…"
    rows[k].append([q, ps[0], list(dict.fromkeys(alts)), kind, LABEL[k], 0, imgs, full if norm(full) != norm(ps[0]) else None, x["id"]])
if WANT_MODE:
    json.dump(want_ids, open("/home/user/anki/topics/want_pics.json", "w")); print({k: len(v) for k, v in want_ids.items()}); sys.exit()
os.makedirs(f"{SITE}/data/topics", exist_ok=True)
for k, rs in rows.items():
    random.Random("topic:" + k).shuffle(rs)
    pic = [r for r in rs if r[6]]; txt = [r for r in rs if not r[6]]
    rs = pic[:N] + txt[:max(0, N - len(pic))]          # every fetched picture card, then text cards
    random.Random("mix:" + k).shuffle(rs)
    for r in rs:
        if r[7] is None: del r[7:8]; r.insert(7, None)
    json.dump([r[:8] for r in rs], open(f"{SITE}/data/topics/{k}.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    json.dump([r[8] for r in rs], open(f"/home/user/anki/topics/used_{k}.json", "w"))
    print(k, len(rows[k]), "->", len(rs))
