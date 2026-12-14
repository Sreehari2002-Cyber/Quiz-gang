# Run ONLY on freshly built shards (build_bank.py calls it); running it twice stacks the extra lines.
# Put the ORIGINAL Anki question wording back into the site's data/q shards (run after build_bank.py).
# Usage: python3 restore_orig.py SITE_DIR QUEUE_JSON CHUNKS_JSON
# - text = cleaned original card front
# - rows whose short rewrite asked a different thing than the card: answer/alts from orig/answers.tsv
#   (idx, answer, alts ';', directive) and the original card's question
# - multi-part cards whose answer is one part: a "Type only the answer to: ..." line is added
# - questions already played (PROTECT positions) are left exactly as they were
import json, re, glob, sys, os, unicodedata
SITE, QF, CF = sys.argv[1:4]
HERE = os.path.dirname(os.path.abspath(__file__))
PROTECT = {477,398,410,464,548,642,469,405,51,670,202,585,547,606,94,572,632,213,538,664}  # sets 0-1 (played 13 Dec 2026)
q = json.load(open(QF)); order = [i for c in json.load(open(CF)) for i in c]
ANS = {}
for l in open(f"{HERE}/answers.tsv", encoding="utf-8"):
    if l.strip():
        p = l.rstrip("\n").split("\t"); ANS[int(p[0])] = p
SUB = {}
for l in open(f"{HERE}/sublines.tsv", encoding="utf-8"):
    if l.strip():
        p = l.rstrip("\n").split("\t"); SUB[int(p[0])] = (p[1], [x for x in (p[2] if len(p) > 2 else "").split(";") if x])
n_sh = len(glob.glob(f"{SITE}/data/q/*.json")); SH = 500
out = []
for s in range(n_sh): out += json.load(open(f"{SITE}/data/q/{s}.json", encoding="utf-8"))
assert len(out) == len(order)

DROP = re.compile(r"[<\[\(]\s*(?:video|pics?|images?|visual|bigger image)[^<>\[\]\(\)]{0,30}[>\]\)]"
                  r"|\b(?:bigger )?(?:image|images|video|visual|pics?)\s+(?:to follow|follows?|on (?:the )?next slide)\b\.?"
                  r"|\[[^\]]*points?[^\]]*\]|\((?:no part points|specific answer required|starred tie-breaker question)\)"
                  r"|\((?:written|snowball|theme|r/place)[^)]*\)|\(\s*\+?\d+(?:\.\d+)?(?:\s*\+\s*\d+(?:\.\d+)?)+\s*\)"
                  r"|\(\+\d+/-\d+\)|\+\d+/-\d+|\*\d\b", re.I)
def clean(t):
    t = t.replace("\r", "").replace(" ", " ").replace("•", "\n")
    t = re.sub(r"^\s*(?:Q\s*)?\d{1,4}\s*[.)]\s+(?=\S)", "", t)
    t = re.sub(r"^\s*\(visual\)\s*", "", t, flags=re.I)
    t = DROP.sub(" ", t)
    lines = []
    for ln in t.split("\n"):
        ln = re.sub(r"[ \t]+", " ", ln).strip()
        ln = re.sub(r" +([,?.!;:])", r"\1", ln)
        if ln or (lines and lines[-1]): lines.append(ln)
    return "\n".join(lines).strip()

def n(s): s = unicodedata.normalize("NFKD", s).lower(); return re.sub(r"[^a-z0-9]", "", s)
MULTI_Q = re.compile(r"\b(X and Y|ID X|Id X|Give X|both|name (?:them|both|all)|bonus|and the|and its|identify (?:both|all)|two|three|A and B)\b|\?.*\?|\(\s*a\s*\)|\ba\.\s", re.I | re.S)
stats = {"orig": 0, "new_answer": 0, "directive": 0, "kept": 0}
for k, i in enumerate(order):
    r = out[k]
    if r is None or k in PROTECT: stats["kept"] += 1; continue
    it = q[i]; text = clean(it["q"]); rw = r[0]
    if i in ANS:
        _, a, alts, d = ANS[i]
        r[1] = a; r[2] = list(dict.fromkeys([a] + [x.strip() for x in alts.split(";") if x.strip()])); r[3] = "entity"
        if d: text += "\n\n" + d; stats["directive"] += 1
        stats["new_answer"] += 1
    else:
        core = it.get("core") or it["a"]; c = n(re.sub(r"\(.*?\)", "", core)); a = n(r[1])
        short = not any(n(x) == c for x in r[2]) and len(a) < 0.75 * len(c)
        sep = re.search(r";|\n|,|\band\b|\b[a-dA-D][.)]\s|\bX\b|\bY\b|\d\)|:|/", core)
        part = short and (sep or a not in c or text[-300:].count("?") > 1)
        pic_lost = it["qi"] and not r[6] and re.search(r"\b(pic|picture|image|shown|visual|seen here|photo)", text, re.I)
        if part or pic_lost:
            text += "\n\nType only the answer to: " + rw; stats["directive"] += 1
    # sublines.tsv (position, line, extra alts ';'): the card's own question line, or a plain pointer
    # such as "Type only X." / "Type any one of them.", so the hint never gives a clue (user asked 14 Dec 2026)
    if k in SUB and "\n\nType only the answer to: " in text:
        text = text.rsplit("\n\n", 1)[0] + "\n\n" + SUB[k][0]
        r[2] = list(dict.fromkeys(r[2] + SUB[k][1]))
    r[0] = text; stats["orig"] += 1
    # multi-part card: keep the card's full answer (shown in brackets after the asked part)
    if "\n\nType " in text:
        back = re.sub(r"\s+", " ", re.sub(r"\s*\n\s*", " · ", it["a"].replace("\r", "").strip())).strip(" ·")
        back = re.sub(r" +([,.;:!?])", r"\1", back)
        if back and n(back) != n(r[1]):
            if len(back) > 260: back = back[:257].rsplit(" ", 1)[0] + "…"
            del r[7:]; r.append(back)
for s in range(0, len(out), SH):
    json.dump(out[s:s+SH], open(f"{SITE}/data/q/{s//SH}.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
def norm(s):
    s = unicodedata.normalize("NFKD", str(s)); s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = re.sub(r"&", " and ", s); s = re.sub(r"\(.*?\)", " ", s); s = re.sub(r"[^a-z0-9 ]+", " ", s); s = re.sub(r"\s+", " ", s).strip()
    return s[4:] if s.startswith("the ") else s
names = sorted({norm(a) for r in out if r for a in r[2] if r[3] != "year"} - {""})
json.dump(names, open(f"{SITE}/data/names.json", "w"), ensure_ascii=False)
print(stats)
