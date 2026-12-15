"""Build data/games/*.json for the practice games (map shapes + film years).
Inputs (downloaded once): Natural Earth marine polys + 10m/50m land (public domain),
PublicaMundi us-states.json, imdb_top_1000.csv. Usage: build_games.py SRC_DIR SITE_DIR"""
import csv, json, math, sys, os
from shapely.geometry import shape, box, Point, mapping
from shapely.affinity import translate
from shapely.ops import unary_union
from shapely import make_valid

SRC, SITE = sys.argv[1], sys.argv[2]
OUT = os.path.join(SITE, "data", "games"); os.makedirs(OUT, exist_ok=True)

def path_of(geom, fx, fy, nd=1):
    """SVG path d for a (multi)polygon using projector functions fx, fy."""
    polys = [geom] if geom.geom_type == "Polygon" else [g for g in getattr(geom, "geoms", []) if g.geom_type == "Polygon"]
    out = []
    for p in polys:
        for ring in [p.exterior, *p.interiors]:
            pts = [(round(fx(x, y), nd), round(fy(x, y), nd)) for x, y in ring.coords]
            ded = [pts[0]] + [q for a, q in zip(pts, pts[1:]) if q != a]
            if len(ded) < 3: continue
            out.append("M" + "L".join(f"{x:g} {y:g}" for x, y in ded) + "Z")
    return "".join(out)

def polys_only(g):
    if g.is_empty: return g
    if g.geom_type in ("Polygon", "MultiPolygon"): return g
    return unary_union([x for x in getattr(g, "geoms", []) if x.geom_type in ("Polygon", "MultiPolygon")]) if hasattr(g, "geoms") else g

# ---------- US states: whole map (Albers, Alaska and Hawaii as insets), one state highlighted ----------
def albers(lon0, lat0, p1, p2):
    r = math.radians; n = (math.sin(r(p1)) + math.sin(r(p2))) / 2
    C = math.cos(r(p1)) ** 2 + 2 * n * math.sin(r(p1)); rho0 = math.sqrt(C - 2 * n * math.sin(r(lat0))) / n
    def f(lon, lat):
        rho = math.sqrt(max(0, C - 2 * n * math.sin(r(lat)))) / n; th = n * r(lon - lon0)
        return rho * math.sin(th), rho0 - rho * math.cos(th)
    return f
us = json.load(open(os.path.join(SRC, "us.json")))
main_p, ak_p, hi_p = albers(-96, 37.5, 29.5, 45.5), albers(-154, 50, 55, 65), albers(-157, 3, 8, 18)
W, H = 960, 600
def fitter(geoms, proj, box_):
    xs, ys = [], []
    for g in geoms:
        for q in (g.geoms if hasattr(g, "geoms") else [g]):
            for x, y in q.exterior.coords: a, b = proj(x, y); xs.append(a); ys.append(b)
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    bx0, by0, bx1, by1 = box_
    sc = min((bx1 - bx0) / (x1 - x0), (by1 - by0) / (y1 - y0))
    ox = bx0 + ((bx1 - bx0) - (x1 - x0) * sc) / 2; oy = by0 + ((by1 - by0) - (y1 - y0) * sc) / 2
    return lambda a, b: (ox + (a - x0) * sc, oy + (y1 - b) * sc)
def geom_of(f):
    g = shape(f["geometry"])
    if f["properties"]["name"] == "Alaska":
        g = unary_union([translate(p, -360 if p.bounds[0] > 0 else 0) for p in (g.geoms if hasattr(g, "geoms") else [g])])
    return g
feats = [f for f in us["features"] if f["properties"]["name"] != "Puerto Rico"]
lower48 = fitter([geom_of(f) for f in feats if f["properties"]["name"] not in ("Alaska", "Hawaii")], main_p, (10, 10, 950, 520))
ak = fitter([geom_of(f) for f in feats if f["properties"]["name"] == "Alaska"], ak_p, (30, 440, 250, 590))
hi = fitter([geom_of(f) for f in feats if f["properties"]["name"] == "Hawaii"], hi_p, (290, 500, 440, 590))
CITIES = {  # state: (capital, largest city by city population, 2020 census)
 "Alabama": ("Montgomery", "Huntsville"), "Alaska": ("Juneau", "Anchorage"), "Arizona": ("Phoenix", "Phoenix"),
 "Arkansas": ("Little Rock", "Little Rock"), "California": ("Sacramento", "Los Angeles"), "Colorado": ("Denver", "Denver"),
 "Connecticut": ("Hartford", "Bridgeport"), "Delaware": ("Dover", "Wilmington"), "Florida": ("Tallahassee", "Jacksonville"),
 "Georgia": ("Atlanta", "Atlanta"), "Hawaii": ("Honolulu", "Honolulu"), "Idaho": ("Boise", "Boise"),
 "Illinois": ("Springfield", "Chicago"), "Indiana": ("Indianapolis", "Indianapolis"), "Iowa": ("Des Moines", "Des Moines"),
 "Kansas": ("Topeka", "Wichita"), "Kentucky": ("Frankfort", "Louisville"), "Louisiana": ("Baton Rouge", "New Orleans"),
 "Maine": ("Augusta", "Portland"), "Maryland": ("Annapolis", "Baltimore"), "Massachusetts": ("Boston", "Boston"),
 "Michigan": ("Lansing", "Detroit"), "Minnesota": ("Saint Paul", "Minneapolis"), "Mississippi": ("Jackson", "Jackson"),
 "Missouri": ("Jefferson City", "Kansas City"), "Montana": ("Helena", "Billings"), "Nebraska": ("Lincoln", "Omaha"),
 "Nevada": ("Carson City", "Las Vegas"), "New Hampshire": ("Concord", "Manchester"), "New Jersey": ("Trenton", "Newark"),
 "New Mexico": ("Santa Fe", "Albuquerque"), "New York": ("Albany", "New York City"), "North Carolina": ("Raleigh", "Charlotte"),
 "North Dakota": ("Bismarck", "Fargo"), "Ohio": ("Columbus", "Columbus"), "Oklahoma": ("Oklahoma City", "Oklahoma City"),
 "Oregon": ("Salem", "Portland"), "Pennsylvania": ("Harrisburg", "Philadelphia"), "Rhode Island": ("Providence", "Providence"),
 "South Carolina": ("Columbia", "Charleston"), "South Dakota": ("Pierre", "Sioux Falls"), "Tennessee": ("Nashville", "Nashville"),
 "Texas": ("Austin", "Houston"), "Utah": ("Salt Lake City", "Salt Lake City"), "Vermont": ("Montpelier", "Burlington"),
 "Virginia": ("Richmond", "Virginia Beach"), "Washington": ("Olympia", "Seattle"), "West Virginia": ("Charleston", "Charleston"),
 "Wisconsin": ("Madison", "Milwaukee"), "Wyoming": ("Cheyenne", "Cheyenne")}
states = []
for f in us["features"]:
    n = f["properties"]["name"]
    if n == "Puerto Rico": continue
    g = geom_of(f)
    if n == "Alaska":
        proj, place, tol = ak_p, ak, 0.06
    elif n == "Hawaii": proj, place, tol = hi_p, hi, 0.01
    else: proj, place, tol = main_p, lower48, 0.02
    g2 = g.simplify(tol, preserve_topology=True)
    pt = lambda x, y: place(*proj(x, y))
    d = path_of(g2, lambda x, y: pt(x, y)[0], lambda x, y: pt(x, y)[1])
    xs = [pt(x, y) for x, y in (g.exterior.coords if g.geom_type == "Polygon" else max(g.geoms, key=lambda q: q.area).exterior.coords)]
    bx = (min(a for a, b in xs), min(b for a, b in xs), max(a for a, b in xs), max(b for a, b in xs))
    alts = [n]
    if n == "District of Columbia": alts += ["Washington DC", "DC", "Washington D.C."]
    it = {"n": n, "alts": alts, "d": d}
    if n in CITIES: it["cap"], it["big"] = CITIES[n]
    if max(bx[2] - bx[0], bx[3] - bx[1]) < 22: it["ring"] = [round((bx[0] + bx[2]) / 2, 1), round((bx[1] + bx[3]) / 2, 1)]
    states.append(it)
json.dump({"view": f"0 0 {W} {H}", "insets": "M20 430H260V596H20ZM280 490H450V596H280Z", "items": states}, open(os.path.join(OUT, "states.json"), "w"), separators=(",", ":"))
print("states", len(states), os.path.getsize(os.path.join(OUT, "states.json")), [x["n"] for x in states if "ring" in x])

# ---------- water: straits and seas highlighted on a cropped map ----------
mar = json.load(open(os.path.join(SRC, "marine.geojson")))["features"]
land10 = [make_valid(shape(f["geometry"])) for f in json.load(open(os.path.join(SRC, "land10.geojson")))["features"]]
land50 = [make_valid(shape(f["geometry"])) for f in json.load(open(os.path.join(SRC, "land50.geojson")))["features"]]

RENAME = {"Estrecho de Magellanes": "Strait of Magellan", "Karskiye Strait": "Kara Strait", "Selat Bali": "Bali Strait",
          "La Pérouse Strait": "La Perouse Strait", "Øresund": "Oresund", "Bo Hai": "Bohai Sea", "Straits of Florida": "Straits of Florida"}
SKIP = {"Selat Dampier", "Matochkin Shar Strait", "Dmitriy Laptev Strait", "Vil'kitskogo Strait", "Fury and Hecla Strait",
        "Prince of Wales Strait", "M'Clure Strait", "Inner Seas", "Inner Sea", "Davis Sea", "Scotia Sea", "Drake Passage", "Luzon Strait"}
EXTRA_STRAITS = {"Mozambique Channel", "English Channel", "Yucatan Channel", "Drake Passage", "Dardanelles", "Bristol Channel", "Øresund", "Kattegat"}
ALTS = {"Sea of Japan": ["Japan", "East Sea"], "Bosporus": ["Bosphorus", "Istanbul Strait"], "Bab el Mandeb": ["Bab-el-Mandeb", "Mandeb"],
        "Dardanelles": ["Hellespont", "Canakkale"], "Oresund": ["Sound", "Oresund", "Øresund"], "Bohai Sea": ["Bohai", "Bo Hai", "Gulf of Bohai"],
        "Laccadive Sea": ["Lakshadweep Sea", "Laccadive"], "Strait of Magellan": ["Magellan", "Magellan Strait"], "La Perouse Strait": ["La Perouse", "Soya Strait"],
        "Tatar Strait": ["Strait of Tartary", "Tartary", "Tatar"], "English Channel": ["La Manche", "English"], "Drake Passage": ["Drake"],
        "Korea Strait": ["Korea", "Tsushima Strait"], "Strait of Dover": ["Dover", "Pas de Calais"], "Salish Sea": ["Salish"]}
POINTS = [  # famous straits too narrow for Natural Earth: name, lon, lat
    ("Strait of Hormuz", 56.4, 26.55), ("Bering Strait", -168.9, 65.8), ("Strait of Dover", 1.45, 51.0),
    ("Strait of Messina", 15.62, 38.2), ("Strait of Bonifacio", 9.25, 41.35), ("Strait of Otranto", 18.9, 40.2),
    ("Kerch Strait", 36.6, 45.3), ("Sunda Strait", 105.85, -5.95), ("Lombok Strait", 115.75, -8.6),
    ("Strait of Juan de Fuca", -123.6, 48.25), ("Strait of Sicily", 11.6, 37.2), ("Strait of Tiran", 34.45, 27.97),
    ("Skagerrak", 9.0, 57.9), ("Strait of Georgia", -123.7, 49.3),
    ("Drake Passage", -65.0, -58.5, 16), ("Luzon Strait", 121.0, 20.6, 8)]

def core_alts(n):
    a = [n]
    for pre in ("Strait of ", "Straits of ", "Sea of "):
        if n.startswith(pre): a.append(n[len(pre):])
    for suf in (" Strait", " Sea", " Channel", " Passage"):
        if n.endswith(suf): a.append(n[: -len(suf)])
    return a + ALTS.get(n, [])

def render(name, geom, kind, pt=None, minspan=None):
    if geom is not None:
        x0, y0, x1, y1 = geom.bounds
    else:
        x0 = x1 = pt[0]; y0 = y1 = pt[1]
    shift = x1 - x0 > 180
    if shift:  # crosses 180°: work in 0..360
        geom = unary_union([translate(p, 360 if p.bounds[0] < 0 else 0) for p in geom.geoms]) if hasattr(geom, "geoms") else geom
        x0, y0, x1, y1 = geom.bounds
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    k = math.cos(math.radians(max(-72, min(72, cy))))
    span = max((x1 - x0) * k, y1 - y0)
    span = max(span * 1.5, minspan or (5 if kind == "strait" else 8))
    hw, hh = span / k / 2 * 1.25, span / 2      # a little wider than tall
    bx = box(cx - hw, max(-89, cy - hh), cx + hw, min(89, cy + hh))
    src = land10 if span < 30 else land50
    parts = []
    for L in src:
        for dx in ((0, 360) if shift or bx.bounds[2] > 180 else (0,)) + ((-360,) if bx.bounds[0] < -180 else ()):
            Lb = translate(L, dx) if dx else L
            if Lb.intersects(bx): parts.append(polys_only(Lb.intersection(bx)))
    land = unary_union(parts) if parts else None
    W = 400; H = round(W * (bx.bounds[3] - bx.bounds[1]) / ((bx.bounds[2] - bx.bounds[0]) * k))
    sx = W / ((bx.bounds[2] - bx.bounds[0]) * k)
    fx = lambda x, y: (x - bx.bounds[0]) * k * sx
    fy = lambda x, y: (bx.bounds[3] - y) * sx
    tol = span / 320
    item = {"n": name, "alts": list(dict.fromkeys(core_alts(name))), "w": W, "h": H}
    item["land"] = path_of(land.simplify(tol, preserve_topology=True), fx, fy) if land is not None and not land.is_empty else ""
    if geom is not None:
        g = polys_only(geom.intersection(bx))
        item["sea"] = path_of(g.simplify(tol / 2, preserve_topology=True), fx, fy)
        # small areas also get a ring so they're easy to spot
        if g.area / bx.area < 0.02:
            c = g.representative_point(); item["ring"] = [round(fx(c.x, c.y), 1), round(fy(c.x, c.y), 1)]
    else:
        item["ring"] = [round(fx(*pt), 1), round(fy(*pt), 1)]
    return item

straits, seas = [], []
for f in mar:
    p = f["properties"]; n = p["name"]; c = p["featurecla"]
    if not n or n in SKIP: continue
    if c == "strait" or n in EXTRA_STRAITS: kind = "strait"
    elif c == "sea": kind = "sea"
    else: continue
    g = make_valid(shape(f["geometry"]))
    it = render(RENAME.get(n, n), g, kind)
    (straits if kind == "strait" else seas).append(it)
for n, x, y, *sp in POINTS: straits.append(render(n, None, "strait", (x, y), sp[0] if sp else None))
for nm, lst in (("straits", straits), ("seas", seas)):
    fn = os.path.join(OUT, nm + ".json")
    json.dump({"items": lst}, open(fn, "w"), separators=(",", ":"))
    print(nm, len(lst), os.path.getsize(fn))

# ---------- films: IMDb top 500 by rating, then votes ----------
rows = list(csv.DictReader(open(os.path.join(SRC, "top1000.csv"), encoding="utf-8")))
fix = {"Apollo 13": "1995"}
for r in rows:
    if not r["Released_Year"].isdigit(): r["Released_Year"] = fix.get(r["Series_Title"], "")
rows = [r for r in rows if r["Released_Year"]]
rows.sort(key=lambda r: (-float(r["IMDB_Rating"]), -int(r["No_of_Votes"])))
films = [{"n": r["Series_Title"], "y": int(r["Released_Year"]), "d": r["Director"], "r": float(r["IMDB_Rating"]),
          "g": r["Genre"], "p": r["Overview"].strip(), "c": [r[k] for k in ("Star1", "Star2", "Star3") if r.get(k)]} for r in rows[:500]]
# Oscar wins (the_oscar_award.csv): matched on title and film year (±1, ±2 for English titles of foreign films)
import re, unicodedata
def nz(t):
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower(); t = re.sub(r"^(the|a|an) ", "", t)
    return re.sub(r"[^a-z0-9]", "", t)
OSCAR_TITLE = {"Star Wars: Episode V - The Empire Strikes Back": "The Empire Strikes Back", "Star Wars: Episode VI - Return of the Jedi": "Return of the Jedi",
    "Star Wars: Episode VII - The Force Awakens": "Star Wars: The Force Awakens", "Se7en": "Seven", "Sen to Chihiro no kamikakushi": "Spirited Away",
    "La vita è bella": "Life Is Beautiful", "Gisaengchung": "Parasite", "Shichinin no samurai": "The Seven Samurai", "Nuovo Cinema Paradiso": "Cinema Paradiso",
    "Jodaeiye Nader az Simin": "A Separation", "Ladri di biciclette": "The Bicycle Thief", "El secreto de sus ojos": "The Secret in Their Eyes",
    "Okuribito": "Departures", "Mar adentro": "The Sea Inside", "8½": "Federico Fellini's 8-1/2", "Fanny och Alexander": "Fanny & Alexander",
    "Le notti di Cabiria": "Nights of Cabiria", "Jungfrukällan": "The Virgin Spring", "Viskningar och rop": "Cries and Whispers",
    "Sunrise: A Song of Two Humans": "Sunrise", "Hauru no ugoku shiro": "Howl's Moving Castle", "Kaguyahime no monogatari": "The Tale of The Princess Kaguya",
    "Capharnaüm": "Capernaum", "Der Untergang": "Downfall", "Jagten": "The Hunt", "Lagaan: Once Upon a Time in India": "Lagaan",
    "Dà hóng denglong gaogao guà": "Raise the Red Lantern", "Ba wang bie ji": "Farewell My Concubine", "Central do Brasil": "Central Station",
    "Il conformista": "The Conformist", "Kagemusha": "Kagemusha (The Shadow Warrior)", "Le scaphandre et le papillon": "The Diving Bell and the Butterfly",
    "Mandariinid": "Tangerines", "Relatos salvajes": "Wild Tales", "Smultronstället": "Wild Strawberries", "Höstsonaten": "Autumn Sonata",
    "Cidade de Deus": "City of God", "Kimi no na wa.": "Your Name", "Tonari no Totoro": "My Neighbor Totoro", "Pink Floyd: The Wall": "The Wall"}
AWARD = {"ACTOR IN A LEADING ROLE": "Best Actor", "ACTRESS IN A LEADING ROLE": "Best Actress", "ACTOR IN A SUPPORTING ROLE": "Best Supporting Actor",
    "ACTRESS IN A SUPPORTING ROLE": "Best Supporting Actress", "DIRECTING": "Best Director", "BEST PICTURE": "Best Picture",
    "WRITING (Original Screenplay)": "Best Original Screenplay", "WRITING (Adapted Screenplay)": "Best Adapted Screenplay",
    "INTERNATIONAL FEATURE FILM": "Best International Feature", "MUSIC (Original Score)": "Best Original Score", "MUSIC (Original Song)": "Best Original Song",
    "ANIMATED FEATURE FILM": "Best Animated Feature", "ART DIRECTION": "Best Production Design"}
NO_NAME = {"BEST PICTURE", "INTERNATIONAL FEATURE FILM", "ANIMATED FEATURE FILM", "SPECIAL ACHIEVEMENT AWARD", "SPECIAL AWARD", "HONORARY AWARD"}
def award_label(r):
    c = r["canon_category"]
    lab = AWARD.get(c) or ("Best " + re.sub(r"\s*\((.*)\)", r" (\1)", c.title()).replace(" And ", " and "))
    special = c.startswith(("SPECIAL", "HONORARY"))
    if special: lab = re.sub(r"\s*\((.*)\)", r" (\1)", c.title())
    nm = r["name"].replace("/", ", ").strip()
    if c in NO_NAME or special or not nm: return lab
    if len(nm) > 90: nm = nm[:88].rsplit(",", 1)[0] + " and others"
    return f"{lab}: {nm}"
osc = {}
for r in csv.DictReader(open(os.path.join(SRC, "oscar.csv"), encoding="utf-8")):
    if not r["film"]: continue
    e = osc.setdefault((nz(r["film"]), int(r["year_film"])), [0, 0, []]); e[0] += 1
    if r["winner"] == "True":
        e[1] += 1; e[2].append(award_label(r))
miss = 0
for f in films:
    t = nz(OSCAR_TITLE.get(f["n"], f["n"])); spread = (0, -1, 1, -2, 2) if f["n"] in OSCAR_TITLE else (0, -1, 1)
    hit = next((osc[(t, f["y"] + dy)] for dy in spread if (t, f["y"] + dy) in osc), None)
    f["o"] = hit[1] if hit else 0; f["on"] = hit[0] if hit else 0
    ORDER = ["Best Picture", "Best Director", "Best Actor", "Best Actress", "Best Supporting Actor", "Best Supporting Actress", "Best Original Screenplay", "Best Adapted Screenplay"]
    rank = lambda w: next((i for i, o in enumerate(ORDER) if w == o or w.startswith(o + ":")), 99)
    if hit and hit[2]: f["ow"] = sorted(hit[2], key=rank)
print("films with Oscar wins", sum(1 for f in films if f["o"]))
# the answer is now the film's name: accept the English title of foreign films, and the part after a colon
ENGLISH = {"Il buono, il brutto, il cattivo": "The Good, the Bad and the Ugly", "Cidade de Deus": "City of God", "Sen to Chihiro no kamikakushi": "Spirited Away",
    "La vita è bella": "Life Is Beautiful", "Gisaengchung": "Parasite", "Shichinin no samurai": "Seven Samurai", "Seppuku": "Harakiri",
    "Léon": "Leon: The Professional", "Hotaru no haka": "Grave of the Fireflies", "Nuovo Cinema Paradiso": "Cinema Paradiso", "Oldeuboi": "Oldboy",
    "Mononoke-hime": "Princess Mononoke", "Kimi no na wa.": "Your Name", "Capharnaüm": "Capernaum", "Tengoku to jigoku": "High and Low",
    "Jagten": "The Hunt", "Per qualche dollaro in più": "For a Few Dollars More", "Jodaeiye Nader az Simin": "A Separation",
    "Ladri di biciclette": "Bicycle Thieves", "M - Eine Stadt sucht einen Mörder": "M", "Babam ve Oglum": "My Father and My Son",
    "Ikiru": "To Live", "Bacheha-Ye aseman": "Children of Heaven", "Idi i smotri": "Come and See", "Hauru no ugoku shiro": "Howl's Moving Castle",
    "Der Untergang": "Downfall", "Tonari no Totoro": "My Neighbor Totoro", "El secreto de sus ojos": "The Secret in Their Eyes",
    "Det sjunde inseglet": "The Seventh Seal", "Yôjinbô": "Yojimbo", "Smultronstället": "Wild Strawberries", "Eskiya": "The Bandit",
    "Tôkyô monogatari": "Tokyo Story", "Mandariinid": "Tangerines", "Du rififi chez les hommes": "Rififi", "Höstsonaten": "Autumn Sonata",
    "Dom za vesanje": "Time of the Gypsies", "Relatos salvajes": "Wild Tales", "Kaze no tani no Naushika": "Nausicaa of the Valley of the Wind",
    "La haine": "Hate", "Contratiempo": "The Invisible Guest", "Salinui chueok": "Memories of Murder", "Fa yeung nin wah": "In the Mood for Love",
    "Ah-ga-ssi": "The Handmaiden", "Les quatre cents coups": "The 400 Blows", "Trois couleurs: Rouge": "Three Colors: Red",
    "Portrait de la jeune fille en feu": "Portrait of a Lady on Fire", "Chung Hing sam lam": "Chungking Express",
    "La leggenda del pianista sull'oceano": "The Legend of 1900", "Fanny och Alexander": "Fanny and Alexander",
    "Das Cabinet des Dr. Caligari": "The Cabinet of Dr. Caligari", "Le salaire de la peur": "The Wages of Fear", "La battaglia di Algeri": "The Battle of Algiers",
    "Crna macka, beli macor": "Black Cat, White Cat", "Okuribito": "Departures", "Koe no katachi": "A Silent Voice",
    "La passion de Jeanne d'Arc": "The Passion of Joan of Arc", "Kumonosu-jô": "Throne of Blood", "Kis Uykusu": "Winter Sleep", "Le samouraï": "Le Samourai",
    "Le notti di Cabiria": "Nights of Cabiria", "Zerkalo": "Mirror", "Shin seiki Evangelion Gekijô-ban: Air/Magokoro wo, kimi ni": "The End of Evangelion",
    "Ôkami kodomo no Ame to Yuki": "Wolf Children", "Taegukgi hwinalrimyeo": "Brotherhood of War", "Kakushi-toride no san-akunin": "The Hidden Fortress",
    "La Grande Illusion": "Grand Illusion", "Ivanovo detstvo": "Ivan's Childhood", "Viskningar och rop": "Cries and Whispers",
    "El ángel exterminador": "The Exterminating Angel", "Dà hóng denglong gaogao guà": "Raise the Red Lantern", "Jungfrukällan": "The Virgin Spring",
    "Ba wang bie ji": "Farewell My Concubine", "Yip Man": "Ip Man", "Per un pugno di dollari": "A Fistful of Dollars", "Tenkû no shiro Rapyuta": "Castle in the Sky",
    "Kôkaku Kidôtai": "Ghost in the Shell", "Mou gaan dou": "Infernal Affairs", "Serbuan maut 2: Berandal": "The Raid 2", "8½": "Eight and a Half",
    "Le scaphandre et le papillon": "The Diving Bell and the Butterfly", "Tropa de Elite": "Elite Squad", "Tropa de Elite 2: O Inimigo Agora é Outro": "Elite Squad 2",
    "Festen": "The Celebration", "Mar adentro": "The Sea Inside", "Bom Yeoareum Gaeul Gyeoul Geurigo Bom": "Spring, Summer, Fall, Winter... and Spring",
    "Der Himmel über Berlin": "Wings of Desire", "Les diaboliques": "Diabolique", "Pâfekuto burû": "Perfect Blue", "Bronenosets Potemkin": "Battleship Potemkin",
    "Bin-jip": "3-Iron", "Darbareye Elly": "About Elly", "Yeopgijeogin geunyeo": "My Sassy Girl", "Vozvrashchenie": "The Return",
    "Kaguyahime no monogatari": "The Tale of the Princess Kaguya", "Central do Brasil": "Central Station", "Au revoir les enfants": "Goodbye, Children",
    "Vivre sa vie: Film en douze tableaux": "My Life to Live", "Il conformista": "The Conformist", "La règle du jeu": "The Rules of the Game",
    "Låt den rätte komma in": "Let the Right One In", "Rashômon": "Rashomon", "Das Boot": "The Boat", "Amores perros": "Love's a Bitch",
    "Incendies": "Scorched", "La dolce vita": "The Sweet Life", "La Strada": "The Road"}
EXTRA = {"8½": ["8 1/2", "Otto e mezzo"], "Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb": ["Dr Strangelove"],
    "Star Wars": ["Star Wars: A New Hope", "A New Hope"], "WALL·E": ["Wall-E", "Walle"], "Sunset Blvd.": ["Sunset Boulevard"], "Se7en": ["Seven"],
    "Léon": ["Leon", "The Professional"], "Amélie": ["Amelie"], "Shin seiki Evangelion Gekijô-ban: Air/Magokoro wo, kimi ni": ["Evangelion"],
    "Baahubali 2: The Conclusion": ["Bahubali 2", "Baahubali 2"], "Bãhubali: The Beginning": ["Bahubali", "Baahubali"], "K.G.F: Chapter 1": ["KGF"],
    "Munna Bhai M.B.B.S.": ["Munna Bhai MBBS"], "Kill Bill: Vol. 1": ["Kill Bill 1", "Kill Bill Volume 1"], "Kill Bill: Vol. 2": ["Kill Bill 2", "Kill Bill Volume 2"]}
from collections import Counter
heads = Counter(f["n"].split(":")[0].strip() for f in films)
for f in films:
    n = f["n"]; alts = [n]
    if n in ENGLISH: alts.append(ENGLISH[n]); f["en"] = ENGLISH[n]
    for t in list(alts):
        if ":" in t:
            head, tail = t.split(":", 1)
            tail = tail.strip().split(" - ")[-1].strip()
            if len(tail) > 3: alts.append(tail)
            if heads[head.strip()] == 1 and len(head.strip()) > 3: alts.append(head.strip())
        if " - " in t: alts.append(t.split(" - ")[-1].strip())
    f["alts"] = list(dict.fromkeys(alts + EXTRA.get(n, [])))
json.dump({"items": films}, open(os.path.join(OUT, "films.json"), "w"), separators=(",", ":"), ensure_ascii=False)
print("films", len(films), films[-1])

# countries on each side of every strait and around every sea (hand-written lists)
import subprocess, sys
subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "add_strait_info.py")], check=True)
