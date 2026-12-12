import json, re, sys, unicodedata, collections, os
sys.path.insert(0, os.path.dirname(__file__))
import wd
from templates import T

ROMAN = re.compile(r"^(?=[MDCLXVI])M*(C[MD]|D?C{0,3})(X[CL]|L?X{0,3})(I[XV]|V?I{0,3})$")
STRIP_SUFFIX = [" river", " sea", " ocean", " lake", " mountains", " range", " dynasty", " empire",
                " district", " province", " state", " region", " city", " island", " islands", " desert", " gulf", " bay"]
STRIP_PREFIX = ["river ", "lake ", "mount ", "house of ", "kingdom of ", "republic of ", "the ", "city of ", "state of ", "gulf of ", "bay of "]


def norm(s):
    s = unicodedata.normalize("NFKD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = re.sub(r"\(.*?\)", " ", s)
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    if s.startswith("the "): s = s[4:]
    return s


MANUAL = {
    "People's Republic of China": ["China", "PRC"], "United States": ["USA", "US", "America", "United States of America"],
    "United Kingdom": ["UK", "Britain", "Great Britain", "U.K.", "England", "Scotland", "Wales", "Northern Ireland"], "Republic of China": ["Taiwan", "ROC"],
    "South Korea": ["Korea", "Republic of Korea"], "North Korea": ["DPRK"], "Czech Republic": ["Czechia"], "Czechia": ["Czech Republic"],
    "Ivory Coast": ["Cote d'Ivoire"], "Côte d'Ivoire": ["Ivory Coast"], "Democratic Republic of the Congo": ["DRC", "DR Congo", "Congo Kinshasa", "Congo"],
    "Republic of the Congo": ["Congo", "Congo Brazzaville"], "Kingdom of the Netherlands": ["Netherlands", "Holland"], "Netherlands": ["Holland"],
    "Myanmar": ["Burma"], "Turkey": ["Turkiye"], "Türkiye": ["Turkey"], "Vatican City": ["Vatican"], "Eswatini": ["Swaziland"],
    "North Macedonia": ["Macedonia"], "Timor-Leste": ["East Timor"], "East Timor": ["Timor-Leste"], "Cape Verde": ["Cabo Verde"],
    "Kingdom of Denmark": ["Denmark"], "State of Palestine": ["Palestine"], "Federated States of Micronesia": ["Micronesia"],
    "The Gambia": ["Gambia"], "The Bahamas": ["Bahamas"], "Russia": ["Russian Federation"], "Soviet Union": ["USSR", "Soviet Union"],
    "United Arab Emirates": ["UAE"], "Sri Lanka": ["Ceylon"], "Iran": ["Persia"], "Thailand": ["Siam"],
}


DISPLAY = {"People's Republic of China": "China", "Kingdom of the Netherlands": "Netherlands", "Republic of China": "Taiwan",
           "Kingdom of Denmark": "Denmark", "State of Palestine": "Palestine"}


def entity_alts(info):
    lab = info["label"]
    alts = {lab} | {a for a in info["alts"] if 1 < len(a) <= 60} | set(MANUAL.get(lab, []))
    base = re.sub(r"\s*\(.*?\)", "", lab).strip()
    alts.add(base)
    if info["human"] and "," in base:
        alts.add(base.split(",")[0].strip())
    m = re.search(r"\d+(?:st|nd|rd|th) (?:Viscount|Earl|Duke|Marquess|Baron|Marquis) (?:of )?([A-Z][\w-]+)", base)
    if m: alts.add(m.group(1))
    for a in list(alts):
        n = a.lower()
        for suf in STRIP_SUFFIX:
            if n.endswith(suf) and len(n) - len(suf) >= 3:
                alts.add(a[: len(a) - len(suf)])
        for pre in STRIP_PREFIX:
            if n.startswith(pre) and len(n) - len(pre) >= 3:
                alts.add(a[len(pre):])
    if info["human"]:
        alts |= {f for f in info["family"] if len(f) >= 3}
        words = base.split()
        if (len(words) >= 2 and " of " not in f" {base} " and words[-2].lower() not in ("the", "von", "de", "van", "al", "bin", "ibn")
                and words[-1][:1].isupper() and words[-1].isalpha() and not ROMAN.match(words[-1])
                and words[-1] not in ("Great", "Elder", "Younger", "Jr", "Sr")):
            alts.add(words[-1])
    out = sorted({a.strip() for a in alts if norm(a)})
    return out


def year_ans(val):
    m = re.match(r"^(-?)(\d+)-", val)
    if not m: return None
    y = int(m.group(2))
    if y == 0 or y > 3000: return None
    if m.group(1):
        return f"{y} BC", [f"{y} BC", f"{y} BCE", f"-{y}", f"{y}BC"]
    return str(y), [str(y)]


def main():
    only = set(sys.argv[1:])
    raw = {}
    need = set()
    global CITYCLS
    CITYCLS = {wd.qid(r["t"]) for r in wd.q("SELECT ?t WHERE { ?t wdt:P279* wd:Q515 }")}
    print("city classes", len(CITYCLS))
    SOVS = sorted({wd.qid(r["s"]) for r in wd.q(T[0]["query"])})
    for tp in T:
        if only and tp["id"] not in only: continue
        print("query", tp["id"], flush=True)
        try:
            if tp.get("per_country"):
                rows = []
                for C in SOVS:
                    try:
                        rows += wd.q(tp["query"].replace("{C}", C), tries=3)
                    except Exception as e:
                        print("  FAILED", tp["id"], C)
            else:
                try:
                    rows = wd.q(tp["query"], tries=3, ep=wd.QLEVER)
                except Exception:
                    print("  -> trying WDQS", flush=True)
                    rows = wd.q(tp["query"], tries=2)
        except Exception as e:
            print("  FAILED", tp["id"], e); continue
        print("  rows", len(rows))
        raw[tp["id"]] = rows
        vars_ = set(re.findall(r"\{(\w+)\}", tp["text"]))
        for r in rows:
            for k, v in r.items():
                if v.startswith("http://www.wikidata.org/entity/Q") and (k in vars_ or k == "o"):
                    need.add(wd.qid(v))
    print("labels for", len(need), flush=True)
    L = wd.labels(need)
    qs = []
    for tp in T:
        if tp["id"] not in raw: continue
        vars_ = set(re.findall(r"\{(\w+)\}", tp["text"]))
        groups = collections.OrderedDict()
        for r in raw[tp["id"]]:
            if "t" in r and wd.qid(r["t"]) not in CITYCLS: continue
            ctx = {}
            ok = True
            for k in vars_:
                v = r.get(k)
                if v is None: ok = False; break
                if v.startswith("http://www.wikidata.org/entity/"):
                    info = L.get(wd.qid(v))
                    if not info or not info["label"]: ok = False; break
                    ctx[k] = info["label"]
                else:
                    ctx[k] = v
            if not ok: continue
            if "y1" in ctx and "y2" in ctx and int(ctx["y2"]) < int(ctx["y1"]): continue
            if "y1" in ctx and int(ctx["y1"]) < 0 and int(ctx["y2"]) >= 0: pass
            if "pos" in ctx and not ctx["pos"][:1].isupper(): continue
            for yk in ("y1", "y2"):
                if yk in ctx and str(ctx[yk]).startswith("-"): ctx[yk] = str(ctx[yk])[1:] + " BC"
            if tp["id"].startswith("river_") and "s" in ctx: ctx["s"] = re.sub(r"\s+[Rr]iver$", "", ctx["s"])
            if "s" in ctx: ctx["s"] = re.sub(r" District$", "", ctx["s"]) if tp["id"] == "india_district" else ctx["s"]
            text = tp["text"].format(**ctx)
            key = (r["s"], text)
            g = groups.setdefault(key, {"text": text, "subj": ctx.get("s"), "sl": int(r.get("sl", 0)), "ans": {}})
            o = r["o"]
            if tp["kind"] == "year":
                ya = year_ans(o)
                if ya: g["ans"][ya[0]] = ya[1]
            else:
                info = L.get(wd.qid(o))
                if info and info["label"]:
                    g["ans"][DISPLAY.get(info["label"], info["label"])] = entity_alts(info)
        # drop ambiguous texts (same text, different subjects) and multi-year answers
        bytext = collections.defaultdict(list)
        for g in groups.values(): bytext[g["text"]].append(g)
        n0 = len(qs)
        for text, gs in bytext.items():
            if len(gs) > 1:
                answers = {frozenset(g["ans"]) for g in gs}
                if len(answers) > 1: continue
            g = gs[0]
            if not g["ans"]: continue
            if tp["kind"] == "year" and len(g["ans"]) > 1: continue
            if not tp["group"] and len(g["ans"]) > 1: continue
            if len(g["ans"]) > 25: continue
            alts = sorted({a for v in g["ans"].values() for a in v if len(a) > 2 or a.isupper() or a.isdigit() or a in g["ans"]})
            if g["subj"] and norm(g["subj"]) in {norm(a) for a in alts}: continue
            nq = norm(text)
            if any(len(norm(a)) >= 3 and re.search(r"\b" + re.escape(norm(a)) + r"\b", nq) for a in g["ans"]): continue
            if g["subj"] and any(norm(a) == norm(g["subj"]) for a in g["ans"]): continue
            if re.search(r"\bQ\d+\b", text): continue
            sl = g["sl"]
            diff = 1 if sl >= 80 else 2 if sl >= 35 else 3
            answer = " / ".join(sorted(g["ans"])[:4]) if len(g["ans"]) <= 4 else ", ".join(sorted(g["ans"])[:4]) + " (and others)"
            qs.append({"t": tp["id"], "c": tp["cat"], "q": text, "a": answer, "alts": alts, "k": tp["kind"], "d": diff, "sl": sl})
        print(f"  {tp['id']}: {len(qs) - n0} questions")
    out = os.path.join(os.path.dirname(__file__), "..", "out")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "generated.json"), "w") as f:
        json.dump(qs, f, ensure_ascii=False)
    c = collections.Counter(q["c"] for q in qs)
    print("TOTAL", len(qs), dict(c))


if __name__ == "__main__":
    main()
