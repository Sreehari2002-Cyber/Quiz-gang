"""Tiny Wikidata SPARQL client with on-disk cache."""
import hashlib, json, os, re, time, urllib.error, urllib.parse, urllib.request

CACHE = os.path.join(os.path.dirname(__file__), "..", "cache")
os.makedirs(CACHE, exist_ok=True)
EP = "https://query.wikidata.org/sparql"
QLEVER = "https://qlever.dev/api/wikidata"
PREFIX = """PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX p: <http://www.wikidata.org/prop/>
PREFIX ps: <http://www.wikidata.org/prop/statement/>
PREFIX pq: <http://www.wikidata.org/prop/qualifier/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX schema: <http://schema.org/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX bd: <http://www.bigdata.com/rdf#>
"""


def q(query, tries=5, ep=None):
    key = hashlib.sha1(query.encode()).hexdigest()
    path = os.path.join(CACHE, key + ".json")
    if os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    data = urllib.parse.urlencode({"query": PREFIX + query}).encode()
    i = -1
    while True:
        i += 1
        if i >= tries: break
        try:
            req = urllib.request.Request(ep or EP, data=data, headers={
                "User-Agent": "quiz-builder/0.1 (private study project)",
                "Accept": "application/sparql-results+json",
                "Content-Type": "application/x-www-form-urlencoded"})
            with urllib.request.urlopen(req, timeout=90) as r:
                js = json.load(r)
            rows = []
            for b in js["results"]["bindings"]:
                rows.append({k: v["value"] for k, v in b.items()})
            with open(path, "w") as f:
                json.dump(rows, f)
            time.sleep(1)
            return rows
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")
            m = re.search(r"retry in (\d+)s", body)
            wait = int(m.group(1)) + 3 if m else 10 * (i + 1)
            if m: tries += 1
            print("  retry", i, e.code, body[:160].replace("\n", " "), "wait", wait, flush=True)
            if i < tries - 1: time.sleep(min(wait, 1300))
            continue
        except Exception as e:  # noqa
            wait = 10 * (i + 1)
            print("  retry", i, type(e).__name__, str(e)[:120], "wait", wait, flush=True)
            time.sleep(wait)
    raise RuntimeError("query failed: " + query[:200])


def qid(uri):
    return uri.rsplit("/", 1)[-1]


def labels(qids, chunk=300):
    """Return {qid: {"label": str, "alts": [str], "family": [str], "human": bool}}."""
    out = {}
    qids = sorted(set(qids))
    for i in range(0, len(qids), chunk):
        vals = " ".join("wd:" + x for x in qids[i:i + chunk])
        rows = q(f"""SELECT ?x ?l ?a ?fl ?h WHERE {{
  VALUES ?x {{ {vals} }}
  OPTIONAL {{ ?x rdfs:label ?l FILTER(lang(?l)="en") }}
  OPTIONAL {{ ?x skos:altLabel ?a FILTER(lang(?a)="en") }}
  OPTIONAL {{ ?x wdt:P734 ?f. ?f rdfs:label ?fl FILTER(lang(?fl)="en") }}
  OPTIONAL {{ ?x wdt:P31 wd:Q5 BIND(1 AS ?h) }}
}}""")
        for r in rows:
            d = out.setdefault(qid(r["x"]), {"label": None, "alts": set(), "family": set(), "human": False})
            if "l" in r: d["label"] = r["l"]
            if "a" in r: d["alts"].add(r["a"])
            if "fl" in r: d["family"].add(r["fl"])
            if "h" in r: d["human"] = True
    return out
