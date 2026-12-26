#!/usr/bin/env python3
"""Draws Magellan's artwork: a poster for each day's topic (art/<topic>.svg), the sign-in globe,
the Paisa Vasooli coin and a cover for every game (art/games/<game>.svg).

  python3 tools/design/build_art.py <ne_110m_land.geojson>

Land comes from Natural Earth (public domain). The map covers reuse the shapes in data/games/*.json.
Needs shapely. Posters are 600x600 and get cropped, so the subject stays near the middle.
"""
import json, math, os, re, sys
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import unary_union

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
OUT = os.path.join(ROOT, "art")
BLUE, RED, GREEN, PLUM, ROSE, TEAL, AMBER, NIGHT = "#2442d0", "#e2472f", "#0d7a52", "#5f3aa8", "#c5295f", "#0b7f8a", "#f5b81f", "#141a2e"
WHITE = "#ffffff"


def save(name, w, h, body, ground):
    p = os.path.join(OUT, name + ".svg")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w") as f:
        f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" preserveAspectRatio="xMidYMid slice">'
                f'<rect width="{w}" height="{h}" fill="{ground}"/>{body}</svg>\n')
    print(name, os.path.getsize(p))


num = lambda v: f"{v:.1f}".rstrip("0").rstrip(".")
def ring(pts, close=True):
    return "M" + "L".join(f"{num(x)} {num(y)}" for x, y in pts) + ("Z" if close else "")
def geom(g):
    if g.is_empty: return ""
    parts = g.geoms if hasattr(g, "geoms") else [g]
    return "".join(ring(r.coords[:-1]) for q in parts if q.geom_type == "Polygon" for r in [q.exterior, *q.interiors])
circ = lambda x, y, r, fill, extra="": f'<circle cx="{num(x)}" cy="{num(y)}" r="{num(r)}" fill="{fill}" {extra}/>'
rect = lambda x, y, w, h, fill, extra="": f'<rect x="{num(x)}" y="{num(y)}" width="{num(w)}" height="{num(h)}" fill="{fill}" {extra}/>'
path = lambda d, fill, extra="": f'<path d="{d}" fill="{fill}" {extra}/>'
line = lambda d, col, w, extra="": f'<path d="{d}" fill="none" stroke="{col}" stroke-width="{w}" {extra}/>'


# ---------- globe ----------
class Globe:
    def __init__(self, lon0, lat0, cx, cy, r):
        self.l0, self.p0, self.cx, self.cy, self.r = math.radians(lon0), math.radians(lat0), cx, cy, r

    def raw(self, lon, lat):
        l, p = math.radians(lon) - self.l0, math.radians(lat)
        c = math.sin(self.p0) * math.sin(p) + math.cos(self.p0) * math.cos(p) * math.cos(l)
        x = math.cos(p) * math.sin(l)
        y = math.cos(self.p0) * math.sin(p) - math.sin(self.p0) * math.cos(p) * math.cos(l)
        return x, y, c

    def xy(self, x, y):
        return self.cx + self.r * x, self.cy - self.r * y

    def polygon(self, coords):
        pts, seen = [], False
        for (a, b), (c, d) in zip(coords, coords[1:]):
            n = max(1, int(max(abs(c - a), abs(d - b)) / 2))
            for k in range(n):
                x, y, z = self.raw(a + (c - a) * k / n, b + (d - b) * k / n)
                if z < 0:                      # behind the globe: slide the point out to the edge
                    m = math.hypot(x, y) or 1
                    x, y = x / m, y / m
                else:
                    seen = True
                pts.append(self.xy(x, y))
        return Polygon(pts).buffer(0) if seen and len(pts) > 3 else Polygon()

    def lines(self, coords, step=2):
        out, cur = [], []
        for (a, b), (c, d) in zip(coords, coords[1:]):
            n = max(1, int(max(abs(c - a), abs(d - b)) / step))
            for k in range(n + 1):
                x, y, z = self.raw(a + (c - a) * k / n, b + (d - b) * k / n)
                if z > 0.02: cur.append(self.xy(x, y))
                elif cur: out.append(cur); cur = []
        if cur: out.append(cur)
        return out


# the 1519-1522 voyage: Sanlucar, Rio, San Julian, the strait, Guam, Cebu, Tidore, the Cape, home
ROUTE = [(-6.4, 36.8), (-12, 32), (-16, 28), (-20, 15), (-17, 5), (-27, -6), (-38, -20), (-43, -24), (-52, -35), (-61, -42), (-66, -49),
         (-68, -52.4), (-75, -52.8), (-77, -44), (-78, -34), (-90, -24), (-110, -18), (-135, -14), (-160, -2), (-178, 10)]


def smooth(pts, n=8):
    out = []
    for i in range(len(pts) - 1):
        p0, p1, p2, p3 = pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(len(pts) - 1, i + 2)]
        for k in range(n):
            t = k / n
            out.append(tuple(.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t
                                   + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t ** 3) for j in (0, 1)))
    return out + [pts[-1]]


def globe(land, lon0, lat0, cx, cy, r, sea, earth, route, uid):
    g = Globe(lon0, lat0, cx, cy, r)
    shapes = unary_union([g.polygon(list(q.exterior.coords)) for q in land]).simplify(.7)
    shade = Point(cx, cy).buffer(r, 64).difference(Point(cx - r * .2, cy - r * .2).buffer(r * 1.06, 64))
    grat = "".join(ring(l, False) for lon in range(-180, 180, 20) for l in g.lines([(lon, -80), (lon, 80)], 4))
    grat += "".join(ring(l, False) for lat in range(-60, 80, 20) for l in g.lines([(-180, lat), (180, lat)], 4))
    way = "".join(ring(l, False) for l in g.lines(smooth(ROUTE)))
    ends = [g.raw(*ROUTE[0]), g.raw(-68, -52.4)]
    pins = "".join(circ(*g.xy(x, y), r * .026, WHITE) + circ(*g.xy(x, y), r * .014, route) for x, y, z in ends if z > 0)
    return (circ(cx, cy, r, sea) + line(grat, WHITE, 1, 'opacity=".22"') + path(geom(shapes), earth)
            + path(geom(shapes.intersection(shade)), "#0a1a66", 'opacity=".28"') + path(geom(shade), "#0a1a66", 'opacity=".34"')
            + line(way, route, num(r * .017), f'stroke-linecap="round" stroke-dasharray="{num(r*.045)} {num(r*.032)}"') + pins)


# ---------- topic posters ----------
def posters(land):
    save("hg", 600, 600, globe(land, -42, -8, 330, 330, 262, "#5b78f5", "#e9eeff", "#ffcf3f", "a"), BLUE)
    # the sign-in page: a bigger globe, so the coast of South America and the strait fill the frame
    save("globe", 900, 1100, globe(land, -48, -20, 500, 620, 560, "#4763ea", "#e9eeff", "#ffcf3f", "b"), BLUE)

    # Entertainment: a record on the deck
    cx, cy = 318, 310
    grooves = "".join(circ(cx, cy, r, "none", f'stroke="#3a1024" stroke-width="{2 if r % 24 else 5}"') for r in range(108, 232, 8))
    a = lambda deg, r: (cx + r * math.cos(math.radians(deg)), cy + r * math.sin(math.radians(deg)))
    wedge = lambda s, e, r0, r1: ring([a(s, r0), *[a(s + (e - s) * k / 12, r1) for k in range(13)], *[a(e - (e - s) * k / 12, r0) for k in range(13)]])
    body = (circ(cx + 20, cy + 24, 246, "#7d1439") + circ(cx, cy, 246, "#1c0a14") + grooves
            + path(wedge(-68, -40, 98, 238), "#ffffff", 'opacity=".16"') + path(wedge(112, 140, 98, 238), "#ffffff", 'opacity=".16"')
            + circ(cx, cy, 92, AMBER) + path(f"M{cx-92} {cy}A92 92 0 0 0 {cx+92} {cy}Z", RED) + circ(cx, cy, 11, "#1c0a14")
            # tonearm
            + line("M566 84L556 300L470 408", "#7d1439", 18, 'transform="translate(14 18)" stroke-linejoin="round"')
            + line("M566 84L556 300L470 408", "#ffe3ec", 16, 'stroke-linejoin="round"')
            + '<g transform="rotate(38 462 418)">' + rect(446, 392, 34, 56, WHITE) + rect(446, 434, 34, 14, RED) + "</g>"
            + circ(566, 84, 44, "#ffe3ec") + circ(566, 84, 24, "#7d1439"))
    save("ent", 600, 600, body, ROSE)

    # Art and culture: an arcade in low sun, with a sphere
    arch = lambda x, w, top, base: f"M{x} {base}V{top}A{w/2} {w/2} 0 0 1 {x+w} {top}V{base}Z"
    body = rect(0, 430, 600, 170, "#f3b340") + circ(118, 176, 62, "#ffcf6b")
    body += rect(196, 96, 404, 334, "#fbeee9") + rect(196, 96, 404, 26, "#e6cfd6") + rect(196, 122, 404, 8, "#c9a9bd")
    for x in (226, 358, 490):
        body += path(arch(x, 96, 258, 430), "#2c1757") + path(f"M{x} 430V258A48 48 0 0 1 {x+48} 210A48 48 0 0 1 {x+30} 258V430Z", "#c9a9bd")
    body += path("M196 430L322 430L118 600L-70 600Z", "#c4801f") + path("M454 430H490L300 600H246Z", "#c4801f") + path("M322 430H358L150 600H140Z", "#c4801f")
    body += path("M398 468C330 500 250 550 196 600H282C330 566 392 536 440 512Z", "#8a5410", 'opacity=".6"')
    body += circ(420, 470, 50, RED) + path("M420 420A50 50 0 0 1 420 520A74 74 0 0 0 420 420Z", "#a62a1a") + circ(400, 450, 9, "#ff9a85")
    save("art", 600, 600, body, PLUM)

    # Science: a ringed planet and its moons
    def ring_half(rx, ry, w, col, upper):
        s = 0 if not upper else 1
        return line(f"M{300-rx} 300A{rx} {ry} 0 0 {s} {300+rx} 300", col, w)
    stars = "".join(circ(x, y, r, WHITE) for x, y, r in [(70, 90, 3), (150, 190, 2), (520, 70, 3), (560, 230, 2), (90, 420, 2.5), (180, 540, 3), (470, 520, 2), (390, 60, 2), (30, 270, 2), (560, 440, 3)])
    body = stars + '<g transform="rotate(-20 300 300)">'
    body += ring_half(278, 74, 30, "#9fe0dc", True) + ring_half(238, 60, 12, "#5fc0bf", True)
    body += circ(300, 300, 150, "#ffd98a")
    planet = Point(300, 300).buffer(150, 64)
    for y, h, c in [(182, 26, "#f7b955"), (232, 18, "#f0923f"), (276, 40, "#f7b955"), (340, 22, "#f0923f"), (386, 30, "#e2673a")]:
        body += path(geom(planet.intersection(box(100, y, 500, y + h))), c)
    body += path(geom(planet.difference(Point(262, 262).buffer(162, 64))), "#7a2c2c", 'opacity=".38"')
    body += ring_half(278, 74, 30, "#d3f4f0", False) + ring_half(238, 60, 12, "#8fd8d4", False) + "</g>"
    body += circ(476, 138, 30, "#e9fbf9") + path("M476 108A30 30 0 0 1 476 168A44 44 0 0 0 476 108Z", "#8fd8d4") + circ(116, 470, 17, "#ffcf6b")
    save("sci", 600, 600, body, TEAL)

    # Business: a skyline that climbs like a chart
    body = circ(196, 190, 74, "#fff3c9")
    towers = [(70, 86, 400, "#e2472f", "#a92e1b"), (176, 86, 330, "#ffffff", "#e3cf98"), (282, 92, 252, "#2442d0", "#16288a"), (396, 104, 150, "#1b1f33", "#0b0e1c")]
    for x, w, y, face, side in towers:
        body += path(f"M{x+w} {y}L{x+w+26} {y+22}V600H{x+w}Z", side) + rect(x, y, w, 600 - y, face)
        lit = {"#ffffff": "#f5b81f", "#e2472f": "#ffd3c9", "#2442d0": "#9fb3ff", "#1b1f33": "#ffcf3f"}[face]
        cols = 3
        for i, wy in enumerate(range(y + 24, 590, 34)):
            for c in range(cols):
                if (i * 5 + c * 3 + x) % 7 == 0: continue
                body += rect(x + 14 + c * (w - 28 + 8) / cols, wy, (w - 28 - 16) / cols, 18, lit)
    body += rect(444, 84, 8, 66, "#1b1f33") + circ(448, 84, 9, RED)
    save("biz", 600, 600, body, AMBER)

    # Literature and travel: a boat with an open book for sails
    body = circ(420, 190, 92, "#ffcf6b")
    wave = lambda y, amp, step, off: f"M0 600V{y}" + "".join(f"Q{x + step/4 - off} {y-amp} {x + step/2 - off} {y}T{x + step - off} {y}" for x in range(0, 900, step)) + "V600Z"
    body += path(wave(420, 26, 200, 60), "#a62a1a")
    left = "M296 110C250 92 178 96 122 128V396C178 366 250 362 296 380Z"
    right = "M304 110C350 92 422 96 478 128V396C422 366 350 362 304 380Z"
    body += path(left, WHITE) + path(right, "#ffe2dc") + path("M296 110C284 105 272 102 260 100V371C272 372 284 375 296 380Z", "#f3c5bb") + path("M304 110C316 105 328 102 340 100V371C328 372 316 375 304 380Z", "#e8a99c")
    for k in range(6):
        y = 156 + k * 34
        body += line(f"M148 {y}C180 {y-14} 214 {y-20} 246 {y-19}", "#e2472f", 6, 'stroke-linecap="round" opacity=".55"')
        body += line(f"M{452 if k != 5 else 410} {y if k != 5 else y-12}C420 {y-14} 386 {y-20} 354 {y-19}", "#e2472f", 6, 'stroke-linecap="round" opacity=".55"')
    body += rect(296, 96, 8, 320, "#33110c") + path("M300 58V96L352 78Z", "#33110c")
    body += path("M112 408H488C476 470 424 500 372 500H228C176 500 124 470 112 408Z", "#33110c") + path("M112 408H488L484 424H116Z", "#6b2216")
    body += path(wave(478, 24, 180, 20), "#c93a24") + path(wave(532, 22, 220, 90), "#8f2314")
    save("lit", 600, 600, body, "#d03a22")

    # Sport: a ball landing on the line
    body = path("M-20 470L620 210V600H-20Z", "#0a5f40")
    body += path("M-20 440L620 180V226L-20 486Z", WHITE) + path("M330 312L460 620H512L374 294Z", WHITE)
    body += path("M196 420C240 356 380 330 470 360C520 380 470 440 380 456C290 474 170 470 196 420Z", "#063f2a", 'opacity=".75"')
    bx, by, br = 268, 236, 150
    ball = Point(bx, by).buffer(br, 64)
    body += circ(bx, by, br, "#dcf04a") + path(geom(ball.difference(Point(bx - 34, by - 40).buffer(br * 1.06, 64))), "#8fae1c")
    seam = lambda c: geom(ball.intersection(LineString(c).buffer(7)))
    s1 = [(bx - 190 + 150 * math.cos(math.radians(t)), by + 40 + 150 * math.sin(math.radians(t))) for t in range(-90, 91, 4)]
    s2 = [(bx + 188 - 150 * math.cos(math.radians(t)), by - 30 + 150 * math.sin(math.radians(t))) for t in range(-90, 91, 4)]
    body += path(seam(s1), WHITE) + path(seam(s2), WHITE)
    save("spo", 600, 600, body, GREEN)

    # Paisa Vasooli: a big coin on a stack
    def coin(x, y, r, body=""):
        return circ(x + 16, y + 18, r, "#9c4310") + circ(x, y, r, "#e89a1c") + circ(x, y, r * .93, "#ffc93d") + circ(x, y, r * .78, "#f4ae22") + circ(x, y, r * .74, "#ffc93d") + body
    rupee = line("M250 200H378M250 248H378M268 200C352 200 352 296 268 296H252L352 402", "#8a3c0c", 24, 'stroke-linejoin="round"')
    beads = "".join(circ(314 + 176 * math.cos(math.radians(t)), 296 + 176 * math.sin(math.radians(t)), 4.5, "#e89a1c") for t in range(0, 360, 10))
    gleam = geom(Point(314, 296).buffer(190, 64).intersection(Polygon([(90, 330), (330, 60), (400, 60), (110, 400)])))
    stack = ""
    for k, y in enumerate(range(560, 440, -26)):
        x = 470 + (k % 2) * 10
        stack += rect(x, y, 170, 26, "#e89a1c" if k % 2 else "#ffc93d") + rect(x, y + 20, 170, 6, "#b8620f")
    body = coin(314, 296, 206, beads + path(gleam, WHITE, 'opacity=".22"') + rupee) + stack
    save("pv", 600, 600, body, "#c8510f")


# ---------- game covers (400 x 300) ----------
def parse(d):
    out = []
    for part in re.findall(r"M([^MZ]+)Z?", d):
        pts = [tuple(map(float, re.split(r"[ ,]+", p.strip()))) for p in part.split("L") if p.strip()]
        if len(pts) > 2: out.append(Polygon(pts).buffer(0))
    return unary_union(out) if out else Polygon()


def items(g):
    with open(os.path.join(ROOT, "data", "games", g + ".json")) as f:
        return json.load(f)["items"]


def fit(geoms, x, y, w, h):
    b = unary_union(geoms).bounds
    s = min(w / (b[2] - b[0]), h / (b[3] - b[1]))
    ox, oy = x + (w - s * (b[2] - b[0])) / 2, y + (h - s * (b[3] - b[1])) / 2
    from shapely.affinity import affine_transform
    return [affine_transform(g, [s, 0, 0, s, ox - s * b[0], oy - s * b[1]]) for g in geoms]


def country(g, ground, land, hit, pick, shadow, drop=()):
    it = [i for i in items(g) if i["n"] not in drop]
    gs = fit([parse(i["d"]) for i in it], 34, 26, 332, 248)
    gs = [x.simplify(.5) for x in gs]
    whole = unary_union([x.buffer(.6) for x in gs])
    whole = MultiPolygon([q for q in (whole.geoms if hasattr(whole, "geoms") else [whole]) if q.area > 1.5])
    body = f'<g transform="translate(7 8)">{path(geom(whole.simplify(.6)), shadow)}</g>'
    small = lambda q: MultiPolygon([r for r in (q.geoms if hasattr(q, "geoms") else [q]) if r.geom_type == "Polygon" and r.area > 1.5])
    body += path("".join(geom(small(x)) for i, x in zip(it, gs) if i["n"] != pick), land, f'stroke="{ground}" stroke-width="1.1" stroke-linejoin="round"')
    body += path("".join(geom(small(x)) for i, x in zip(it, gs) if i["n"] == pick), hit, f'stroke="{ground}" stroke-width="1.1"')
    assert any(i["n"] == pick for i in it), (g, pick, [i["n"] for i in it][:60])
    save("games/" + g, 400, 300, body, ground)


def water(g, pick, ground, land, hit, coast):
    it = next(i for i in items(g) if i["n"] == pick)
    frame = box(0, 10, 400, 310)
    from shapely.affinity import translate
    cut = lambda d: translate(parse(d).intersection(frame).simplify(.5), 0, -10)
    body = f'<g transform="translate(3 4)">{path(geom(cut(it["land"])), coast)}</g>' + path(geom(cut(it["land"])), land) + (path(geom(cut(it["sea"])), hit) if it.get("sea") else "")
    if it.get("ring"): body += circ(it["ring"][0], it["ring"][1] - 10, 30, "none", f'stroke="{hit}" stroke-width="9"')
    save("games/" + g, 400, 300, body, ground)


def covers():
    country("states", BLUE, "#c9d4ff", AMBER, "Texas", "#152a93", drop=("Alaska", "Hawaii"))
    country("china", RED, "#ffd9d1", NIGHT, "Sichuan", "#a12b18", drop=("Hong Kong", "Macao"))
    country("japan", "#ffd9e4", "#ffffff", ROSE, "Hokkaido", "#efa9bf", drop=("Okinawa",))
    country("italy", GREEN, "#cdeedd", AMBER, "Tuscany", "#07573a")
    country("france", "#dbe4ff", "#ffffff", BLUE, "Occitanie", "#aebdf5")
    country("uk", NIGHT, "#c9d4ff", RED, "Scotland", "#05070f")
    water("straits", "Strait of Gibraltar", "#0b7f8a", "#d6f1ee", AMBER, "#075c64")
    water("seas", "Mediterranean Sea", "#bfe6ea", "#ffffff", TEAL, "#8fcbd2")

    # flags, animals and the rest are drawn as simple objects
    def pole(x, y, h, w, bands, vertical=False):
        s = rect(x - 7, y - 10, 7, h, NIGHT) + circ(x - 3.5, y - 14, 8, NIGHT)
        fh, wave = w * .62, w * .07
        top = lambda u, dy: f"{num(x + w*u)} {num(y + dy + math.sin(u * math.pi * 2) * wave)}"
        n = len(bands)
        for k, c in enumerate(bands):
            if vertical:
                u0, u1 = k / n, (k + 1) / n
                us = [u0 + (u1 - u0) * i / 8 for i in range(9)]
                d = "M" + "L".join(top(u, 0) for u in us) + "L" + "L".join(top(u, fh) for u in reversed(us)) + "Z"
            else:
                us = [i / 20 for i in range(21)]
                d = "M" + "L".join(top(u, fh * k / n) for u in us) + "L" + "L".join(top(u, fh * (k + 1) / n) for u in reversed(us)) + "Z"
            s += path(d, c)
        us = [.5 + .26 * i / 8 for i in range(9)]
        return s + path("M" + "L".join(top(u, 0) for u in us) + "L" + "L".join(top(u, fh) for u in reversed(us)) + "Z", "#000", 'opacity=".12"')
    save("games/flags", 400, 300, pole(46, 60, 260, 150, [RED, WHITE, GREEN], True) + pole(226, 104, 260, 150, [BLUE, AMBER]) , "#ffcf3f")

    # wild animals: a big cat's eye and coat
    spots = ""
    import random
    rnd = random.Random(7)
    pts = []
    while len(pts) < 46:
        x, y = rnd.uniform(-10, 410), rnd.uniform(-10, 310)
        if ((x - 200) / 158) ** 2 + ((y - 150) / 104) ** 2 < 1 or any(math.hypot(x - a, y - b) < 44 for a, b in pts): 
            if rnd.random() < .002: break
            continue
        pts.append((x, y))
    for x, y in pts:
        r, t = rnd.uniform(11, 17), rnd.uniform(0, 360)
        spots += f'<g transform="translate({num(x)} {num(y)}) rotate({num(t)})">' + circ(0, 0, r * .62, "#c4701a") + line(f"M{num(-r)} 0A{num(r)} {num(r)} 0 0 1 {num(r*.6)} {num(-r*.8)}", "#33170a", 7, 'stroke-linecap="round"') + line(f"M{num(r)} {num(r*.2)}A{num(r)} {num(r)} 0 0 1 {num(-r*.5)} {num(r*.86)}", "#33170a", 7, 'stroke-linecap="round"') + "</g>"
    eye = path("M58 168C112 74 262 60 342 128C290 224 140 246 58 168Z", "#33170a") + path("M80 166C130 92 254 84 318 132C268 206 148 222 80 166Z", "#ffe08a")
    lens = Polygon([(80 + (318 - 80) * k / 40, 166 - 34 * k / 40 - 62 * math.sin(math.pi * k / 40)) for k in range(41)] + [(318 - (318 - 80) * k / 40, 132 + 34 * k / 40 + 52 * math.sin(math.pi * k / 40)) for k in range(41)])
    eye += path(geom(lens.intersection(Point(202, 146).buffer(60))), "#0d7a52") + path(geom(lens.intersection(Point(202, 146).buffer(44))), "#3fb27f") + circ(202, 146, 25, "#120803") + circ(184, 128, 9, WHITE)
    save("games/animals", 400, 300, spots + eye, "#f0a23a")

    # ice hockey: puck and stick on the rink
    body = rect(0, 0, 400, 300, "#dcecff") + rect(0, 128, 400, 20, RED) + circ(292, 138, 92, "none", f'stroke="{BLUE}" stroke-width="9"')
    body += path("M20 -20L168 190Q176 204 194 206L300 214Q318 216 316 232Q314 246 296 246L170 240Q148 238 136 222L-16 6Z", "#8fa9cf", 'transform="translate(8 12)"')
    body += path("M20 -20L168 190Q176 204 194 206L300 214Q318 216 316 232Q314 246 296 246L170 240Q148 238 136 222L-16 6Z", "#f5b81f") + path("M206 207L300 214Q318 216 316 232Q314 246 296 246L202 241.500Z", NIGHT)
    body += '<ellipse cx="348" cy="262" rx="40" ry="15" fill="#8fa9cf"/>' + path("M300 226V248A44 17 0 0 0 388 248V226Z", "#05070f") + '<ellipse cx="344" cy="226" rx="44" ry="17" fill="#2b3350"/>'
    save("games/nhl", 400, 300, body, "#dcecff")

    # American football on the yard lines
    body = "".join(path(f"M{x} 300L{x+70} 0H{x+80}L{x+12} 300Z", "#ffffff", 'opacity=".85"') for x in range(-60, 420, 84))
    body += "".join(rect(x, y, 5, 14, WHITE, 'opacity=".85"') for y in (54, 236) for x in range(4, 400, 17))
    body += '<g transform="rotate(-24 200 150)">' + path("M52 168C100 84 300 84 348 168C300 252 100 252 52 168Z", "#063f2a", 'opacity=".6"')
    football = "M46 150C96 62 304 62 354 150C304 238 96 238 46 150Z"
    body += path(football, "#a8481c") + path("M46 150C96 238 304 238 354 150C300 200 100 200 46 150Z", "#74290d")
    body += path("M100 103Q86 150 100 197L116 205Q100 150 116 95Z", WHITE) + path("M300 103Q314 150 300 197L284 205Q300 150 284 95Z", WHITE)
    body += rect(148, 126, 104, 7, WHITE) + "".join(rect(x, 113, 7, 33, WHITE) for x in range(160, 241, 18)) + "</g>"
    save("games/nfl", 400, 300, body, GREEN)

    # films: the projector beam over the seats
    body = path("M58 66L400 -30V250Z", "#ffcf3f") + path("M58 66L400 60V170Z", "#ffe9a3")
    body += rect(-10, 34, 84, 62, "#5a1030") + circ(16, 20, 26, "#5a1030") + circ(58, 14, 20, "#5a1030") + circ(16, 20, 9, ROSE) + circ(58, 14, 7, ROSE) + rect(70, 50, 14, 30, "#ffe3ec")
    for y, r, c, off in [(232, 25, "#8b1c45", 0), (274, 31, "#5a1030", 34)]:
        for x in range(-20 + off, 440, 72):
            body += circ(x, y - r * .7, r * .72, c) + path(f"M{x-r*1.2:.0f} 310V{y+r*.7:.0f}Q{x} {y-r*.1:.0f} {x+r*1.2:.0f} {y+r*.7:.0f}V310Z", c)
    save("games/films", 400, 300, body, ROSE)

    # Hitchcock: a spiral, for vertigo
    turns = 7
    at = lambda t, w: (200 + (w + 40 * t / 360) * math.cos(math.radians(t)), 150 + (w + 40 * t / 360) * math.sin(math.radians(t)))
    arm = unary_union([Polygon([at(t, 4), at(t + 12, 4), at(t + 12, 24), at(t, 24)]).buffer(.05) for t in range(0, 360 * turns, 12)])
    arm = arm.intersection(box(0, 0, 400, 300))
    body = path(geom(arm.simplify(.3)), "#ff7a2e") + circ(200, 150, 12, NIGHT)
    save("games/hitchcock", 400, 300, body, NIGHT)

    # literature: spines on a shelf
    x, body = 26, rect(0, 252, 400, 48, "#32195f") + rect(0, 252, 400, 8, "#7d5bc2")
    for w, h, c, b in [(34, 178, RED, "#ffd3c9"), (24, 150, AMBER, "#5a3a00"), (46, 204, WHITE, BLUE), (30, 168, TEAL, "#cdf0ec"), (22, 190, NIGHT, AMBER), (40, 156, ROSE, "#ffd9e4"), (28, 184, "#c9d4ff", BLUE)]:
        body += rect(x, 252 - h, w, h, c) + rect(x + w - 6, 252 - h, 6, h, "#000", 'opacity=".16"') + rect(x, 252 - h + 18, w, 7, b) + rect(x, 252 - 34, w, 7, b) + rect(x + w / 2 - 2.5, 252 - h + 42, 5, h * .38, b)
        x += w + 5
    body += '<g transform="rotate(14 330 252)">' + rect(318, 78, 34, 174, GREEN) + rect(346, 78, 6, 174, "#000", 'opacity=".16"') + rect(318, 98, 34, 7, AMBER) + rect(318, 216, 34, 7, AMBER) + "</g>"
    save("games/books", 400, 300, body, PLUM)

    # elements: electron shells
    body = "".join(circ(200, 150, r, "none", f'stroke="{WHITE}" stroke-width="3" opacity="{o}"') for r, o in [(58, .9), (98, .7), (138, .5), (178, .35)])
    for r, n, ph, c in [(58, 2, 30, AMBER), (98, 8, 12, WHITE), (138, 9, 0, "#ffcf3f"), (178, 6, 20, WHITE)]:
        for k in range(n):
            t = math.radians(ph + 360 * k / n)
            body += circ(200 + r * math.cos(t), 150 + r * math.sin(t), 9, c)
    for dx, dy, c in [(-11, -9, RED), (12, -8, WHITE), (0, 11, RED), (-15, 11, WHITE), (15, 10, RED), (0, -19, WHITE)]:
        body += circ(200 + dx, 150 + dy, 13, c)
    save("games/elements", 400, 300, body, TEAL)


if __name__ == "__main__":
    with open(sys.argv[1]) as f:
        fc = json.load(f)["features"]
    land = [q for x in fc for g in [shape(x["geometry"])] for q in (g.geoms if hasattr(g, "geoms") else [g])]
    posters(land)
    covers()
