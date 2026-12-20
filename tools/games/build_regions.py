"""Map games for China, Japan, Italy, France and the UK, in the same format as states.json.

Source: Natural Earth admin-1 (50m for China, 10m for the others) plus the 50m admin-0
shapes of Hong Kong and Macao, cut down to one file (project files quiz/games_src/regions_src.geojson).
Usage: python3 tools/games/build_regions.py <regions_src.geojson>
Each output: {view, insets?, items:[{n, alts, d, cap?, big?, note?, ring?}]}
"""
import json, math, os, sys
from shapely.geometry import shape, box as bbox
from shapely.ops import unary_union, transform

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "data", "games")
src = json.load(open(sys.argv[1]))["features"]

def plate(lat0):
    k = math.cos(math.radians(lat0))
    return lambda lon, lat: (lon * k, lat)

def albers(lon0, lat0, p1, p2):
    r = math.radians; n = (math.sin(r(p1)) + math.sin(r(p2))) / 2
    C = math.cos(r(p1)) ** 2 + 2 * n * math.sin(r(p1)); rho0 = math.sqrt(C - 2 * n * math.sin(r(lat0))) / n
    def f(lon, lat):
        rho = math.sqrt(max(0, C - 2 * n * math.sin(r(lat)))) / n; th = n * r(lon - lon0)
        return rho * math.sin(th), rho0 - rho * math.cos(th)
    return f

def fit(geoms, proj, box):
    xs, ys = [], []
    for g in geoms:
        for q in (g.geoms if hasattr(g, "geoms") else [g]):
            for x, y in q.exterior.coords: a, b = proj(x, y); xs.append(a); ys.append(b)
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    bx0, by0, bx1, by1 = box
    sc = min((bx1 - bx0) / (x1 - x0), (by1 - by0) / (y1 - y0))
    ox = bx0 + ((bx1 - bx0) - (x1 - x0) * sc) / 2; oy = by0 + ((by1 - by0) - (y1 - y0) * sc) / 2
    return lambda lon, lat: (lambda a, b: (ox + (a - x0) * sc, oy + (y1 - b) * sc))(*proj(lon, lat))

def to_px(g, f):
    g = transform(lambda x, y, z=None: tuple(zip(*[f(a, b) for a, b in zip(x, y)])) if hasattr(x, "__len__") else f(x, y), g)
    g = g.simplify(0.35, preserve_topology=True)
    polys = [g] if g.geom_type == "Polygon" else [p for p in getattr(g, "geoms", []) if p.geom_type == "Polygon"]
    big = max(p.area for p in polys)
    return [p for p in polys if p.area >= min(1.2, big)]

def d_of(polys):
    out = []
    for p in polys:
        for ring in [p.exterior, *p.interiors]:
            pts = [(round(x, 1), round(y, 1)) for x, y in ring.coords]
            ded = [pts[0]] + [q for a, q in zip(pts, pts[1:]) if q != a]
            if len(ded) < 3: continue
            out.append("M" + "L".join(f"{x:g} {y:g}" for x, y in ded) + "Z")
    return "".join(out)

def groups(admin, key):
    out = {}
    for f in src:
        p = f["properties"]
        if p["admin"] != admin: continue
        k = key(p)
        if k: out.setdefault(k, []).append(shape(f["geometry"]).buffer(0))
    return {k: unary_union(v) for k, v in out.items()}

def build(name, geo, info, proj, W, H, inset=None, pad=12):
    """geo: {source key: geometry}; info: {source key: (display name, alts, cap, big, note)}.
    inset: (keys, proj, box) drawn in a framed box."""
    main_keys = [k for k in geo if not inset or k not in inset[0]]
    f_main = fit([geo[k] for k in main_keys], proj, (pad, pad, W - pad, H - pad) if not inset else inset[3])
    f_in = fit([geo[k] for k in inset[0]], inset[1], inset[2]) if inset else None
    items = []
    for k, g in geo.items():
        n, alts, cap, big, note = info[k]
        polys = to_px(g, f_in if inset and k in inset[0] else f_main)
        it = {"n": n, "alts": list(dict.fromkeys([n, *alts])), "d": d_of(polys)}
        if cap: it["cap"] = cap
        if big: it["big"] = big
        if note: it["note"] = note
        u = unary_union(polys); bx = u.bounds
        if max(bx[2] - bx[0], bx[3] - bx[1]) < 22:
            c = u.representative_point() if len(polys) == 1 else u.centroid
            it["ring"] = [round((bx[0] + bx[2]) / 2, 1), round((bx[1] + bx[3]) / 2, 1)]
        items.append(it)
    missing = set(info) - set(geo)
    assert not missing, (name, missing)
    items.sort(key=lambda x: x["n"])
    j = {"view": f"0 0 {W} {H}", "items": items}
    if inset:
        b = inset[2]; m = 8
        j["insets"] = f"M{b[0]-m} {b[1]-m}H{b[2]+m}V{b[3]+m}H{b[0]-m}Z"
    path = os.path.join(OUT, f"{name}.json")
    json.dump(j, open(path, "w"), ensure_ascii=False, separators=(",", ":"))
    print(name, len(items), os.path.getsize(path), [x["n"] for x in items if "ring" in x])

# ---------- China: 31 provinces, autonomous regions and municipalities + Hong Kong and Macao ----------
MUNI = "Municipality run directly by the central government"
SAR = "Special administrative region"
CN = {
 "Anhui": ("Anhui", [], "Hefei", "Hefei", None), "Beijing": ("Beijing", ["Peking"], None, None, "Capital of China. " + MUNI),
 "Chongqing": ("Chongqing", [], None, None, MUNI), "Fujian": ("Fujian", [], "Fuzhou", None, None),
 "Gansu": ("Gansu", [], "Lanzhou", "Lanzhou", None), "Guangdong": ("Guangdong", ["Canton"], "Guangzhou", None, None),
 "Guangxi": ("Guangxi", [], "Nanning", "Nanning", None), "Guizhou": ("Guizhou", [], "Guiyang", "Guiyang", None),
 "Hainan": ("Hainan", [], "Haikou", "Haikou", None), "Hebei": ("Hebei", [], "Shijiazhuang", "Shijiazhuang", None),
 "Heilongjiang": ("Heilongjiang", [], "Harbin", "Harbin", None), "Henan": ("Henan", [], "Zhengzhou", "Zhengzhou", None),
 "Hubei": ("Hubei", [], "Wuhan", "Wuhan", None), "Hunan": ("Hunan", [], "Changsha", "Changsha", None),
 "Inner Mongol": ("Inner Mongolia", ["Inner Mongol", "Nei Mongol", "Nei Menggu"], "Hohhot", None, None),
 "Jiangsu": ("Jiangsu", [], "Nanjing", None, None), "Jiangxi": ("Jiangxi", [], "Nanchang", "Nanchang", None),
 "Jilin": ("Jilin", [], "Changchun", "Changchun", None), "Liaoning": ("Liaoning", [], "Shenyang", "Shenyang", None),
 "Ningxia": ("Ningxia", [], "Yinchuan", "Yinchuan", None), "Qinghai": ("Qinghai", [], "Xining", "Xining", None),
 "Shaanxi": ("Shaanxi", [], "Xi'an", "Xi'an", None), "Shandong": ("Shandong", [], "Jinan", None, None),
 "Shanghai": ("Shanghai", [], None, None, MUNI), "Shanxi": ("Shanxi", [], "Taiyuan", "Taiyuan", None),
 "Sichuan": ("Sichuan", ["Szechuan", "Szechwan"], "Chengdu", "Chengdu", None), "Tianjin": ("Tianjin", ["Tientsin"], None, None, MUNI),
 "Xinjiang": ("Xinjiang", [], "Ürümqi", "Ürümqi", None), "Xizang": ("Tibet", ["Xizang"], "Lhasa", "Lhasa", None),
 "Yunnan": ("Yunnan", [], "Kunming", "Kunming", None), "Zhejiang": ("Zhejiang", [], "Hangzhou", "Hangzhou", None),
 "Hong Kong": ("Hong Kong", ["HK"], None, None, SAR), "Macao": ("Macao", ["Macau"], None, None, SAR),
}
# Hong Kong and Macao are too small to see on the whole map, so they get a zoomed box in the sea
build("china", groups("China", lambda p: p["name"]), CN, albers(105, 35, 25, 47), 900, 700,
      inset=(["Hong Kong", "Macao"], albers(114, 22.3, 21, 23), (735, 560, 880, 680), (12, 12, 888, 688)))

# ---------- Japan: 47 prefectures, Okinawa in a box ----------
JP_CAP = {"Hokkaidō": "Sapporo", "Iwate": "Morioka", "Miyagi": "Sendai", "Ibaraki": "Mito", "Tochigi": "Utsunomiya",
          "Gunma": "Maebashi", "Kanagawa": "Yokohama", "Ishikawa": "Kanazawa", "Yamanashi": "Kōfu", "Aichi": "Nagoya",
          "Mie": "Tsu", "Shiga": "Ōtsu", "Hyōgo": "Kobe", "Shimane": "Matsue", "Kagawa": "Takamatsu", "Ehime": "Matsuyama",
          "Okinawa": "Naha"}
JP_BIG = {"Gunma": "Takasaki", "Mie": "Yokkaichi", "Yamaguchi": "Shimonoseki", "Shizuoka": "Hamamatsu", "Fukushima": None}
def plain(s): return s.translate(str.maketrans("ōŌū", "oOu"))
JP = {}
for p in [f["properties"]["name"] for f in src if f["properties"]["admin"] == "Japan"]:
    n = plain(p); cap = JP_CAP.get(p, p); big = JP_BIG.get(p, cap)
    alts = [a for a in {p, n + "-ken", n + " Prefecture"} if a != n]
    if p == "Tokyo": JP[p] = ("Tokyo", ["Tokyo Metropolis"], None, None, "Capital of Japan. The metropolitan government sits in Shinjuku"); continue
    if p == "Hokkaidō": alts = ["Hokkaidō"]
    if p in ("Kyōto", "Ōsaka"): alts += [n + "-fu"]
    JP[p] = (n, alts, plain(cap), plain(big) if big else None, None)
# main islands only (outlying islands far to the south and east would shrink the map); Okinawa Island in a box
jg = {k: g.intersection(bbox(126.6, 25.9, 128.4, 27.0) if k == "Okinawa" else bbox(128.5, 30.0, 146.0, 45.8))
      for k, g in groups("Japan", lambda p: p["name"]).items()}
build("japan", jg, JP, albers(136, 36, 30, 42), 760, 820,
      inset=(["Okinawa"], albers(127.8, 26.4, 25, 28), (24, 30, 230, 200), (12, 12, 748, 808)))

# ---------- Italy: 20 regions ----------
IT = {
 "Abruzzo": ("Abruzzo", ["Abruzzi"], "L'Aquila", "Pescara", None), "Apulia": ("Apulia", ["Puglia"], "Bari", "Bari", None),
 "Basilicata": ("Basilicata", ["Lucania"], "Potenza", "Potenza", None), "Calabria": ("Calabria", [], "Catanzaro", "Reggio Calabria", None),
 "Campania": ("Campania", [], "Naples", "Naples", None), "Emilia-Romagna": ("Emilia-Romagna", ["Emilia Romagna"], "Bologna", "Bologna", None),
 "Friuli-Venezia Giulia": ("Friuli-Venezia Giulia", ["Friuli Venezia Giulia", "Friuli"], "Trieste", "Trieste", None),
 "Lazio": ("Lazio", ["Latium"], "Rome", "Rome", None), "Liguria": ("Liguria", [], "Genoa", "Genoa", None),
 "Lombardia": ("Lombardy", ["Lombardia"], "Milan", "Milan", None), "Marche": ("Marche", ["The Marches", "Marches"], "Ancona", "Ancona", None),
 "Molise": ("Molise", [], "Campobasso", "Campobasso", None), "Piemonte": ("Piedmont", ["Piemonte"], "Turin", "Turin", None),
 "Sardegna": ("Sardinia", ["Sardegna"], "Cagliari", "Cagliari", None), "Sicily": ("Sicily", ["Sicilia"], "Palermo", "Palermo", None),
 "Toscana": ("Tuscany", ["Toscana"], "Florence", "Florence", None),
 "Trentino-Alto Adige": ("Trentino-Alto Adige", ["Trentino", "South Tyrol", "Trentino-South Tyrol", "Trentino Alto Adige"], "Trento", "Trento", None),
 "Umbria": ("Umbria", [], "Perugia", "Perugia", None), "Valle d'Aosta": ("Aosta Valley", ["Valle d'Aosta", "Aosta"], "Aosta", "Aosta", None),
 "Veneto": ("Veneto", [], "Venice", None, None),
}
build("italy", groups("Italy", lambda p: p["region"]), IT, plate(42), 720, 820)

# ---------- France: 13 metropolitan regions (overseas regions left out) ----------
FR = {
 "Auvergne-Rhône-Alpes": ("Auvergne-Rhône-Alpes", ["Auvergne Rhone Alpes"], "Lyon", "Lyon", None),
 "Bourgogne-Franche-Comté": ("Bourgogne-Franche-Comté", ["Burgundy-Franche-Comté", "Bourgogne Franche Comte"], "Dijon", "Dijon", None),
 "Bretagne": ("Brittany", ["Bretagne"], "Rennes", "Rennes", None),
 "Centre-Val de Loire": ("Centre-Val de Loire", ["Centre Val de Loire", "Centre"], "Orléans", "Tours", None),
 "Corse": ("Corsica", ["Corse"], "Ajaccio", "Ajaccio", None), "Grand Est": ("Grand Est", [], "Strasbourg", "Strasbourg", None),
 "Hauts-de-France": ("Hauts-de-France", ["Hauts de France"], "Lille", "Lille", None),
 "Normandie": ("Normandy", ["Normandie"], "Rouen", "Le Havre", None),
 "Nouvelle-Aquitaine": ("Nouvelle-Aquitaine", ["Nouvelle Aquitaine", "New Aquitaine"], "Bordeaux", "Bordeaux", None),
 "Occitanie": ("Occitanie", ["Occitania"], "Toulouse", "Toulouse", None),
 "Pays de la Loire": ("Pays de la Loire", [], "Nantes", "Nantes", None),
 "Provence-Alpes-Côte-d'Azur": ("Provence-Alpes-Côte d'Azur", ["Provence", "PACA", "Provence Alpes Cote d'Azur"], "Marseille", "Marseille", None),
 "Île-de-France": ("Île-de-France", ["Ile-de-France", "Ile de France", "Paris region"], "Paris", "Paris", None),
}
fr = {k: v for k, v in groups("France", lambda p: p["region"]).items() if k in FR}
build("france", fr, FR, plate(46.5), 760, 760)

# ---------- United Kingdom: 4 nations, England split into its 9 regions ----------
ENG = "Region of England"
UK = {
 "Scotland": ("Scotland", [], "Edinburgh", "Glasgow", "Nation of the UK"), "Wales": ("Wales", ["Cymru"], "Cardiff", "Cardiff", "Nation of the UK"),
 "Northern Ireland": ("Northern Ireland", ["NI", "Ulster"], "Belfast", "Belfast", "Nation of the UK"),
 "Greater London": ("London", ["Greater London"], None, None, "Region of England. Capital of England and the UK"),
 "North East": ("North East England", ["North East"], None, None, ENG), "North West": ("North West England", ["North West"], None, None, ENG),
 "Yorkshire and the Humber": ("Yorkshire and the Humber", ["Yorkshire"], None, "Leeds", ENG),
 "East Midlands": ("East Midlands", [], None, None, ENG), "West Midlands": ("West Midlands", [], None, "Birmingham", ENG),
 "East": ("East of England", ["Eastern", "East Anglia", "East"], None, None, ENG),
 "South East": ("South East England", ["South East"], None, None, ENG), "South West": ("South West England", ["South West"], None, "Bristol", ENG),
}
def ukkey(p):
    return p["region"] if p["geonunit"] == "England" else p["geonunit"]
build("uk", groups("United Kingdom", ukkey), UK, albers(-2.5, 54.5, 50, 59), 640, 900)
