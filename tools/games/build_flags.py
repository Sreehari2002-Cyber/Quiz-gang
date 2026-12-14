"""data/games/flags.json from flag-icons (MIT, github.com/lipis/flag-icons) country.json.
Flag pictures: flags/4x3/<code>.svg rasterised to 400x300 webp in data/games/flags/. Usage: build_flags.py country.json SITE"""
import json, sys, os
src, SITE = sys.argv[1], sys.argv[2]
EX = set("as ai aq aw ax bl bm bq bv cc ck cw cx eh fk fo gf gg gi gl gp gs gu hk hm im io je ky mf mo mp mq ms nc nf nu pf pm pn pr re sh sj sx tc tf tk um vg vi wf yt".split())
ALTS = {"us": ["United States", "USA", "US", "America"], "gb": ["UK", "Britain", "Great Britain", "England"], "ae": ["UAE", "Emirates"],
    "cd": ["DR Congo", "DRC", "Congo Kinshasa", "Zaire"], "cg": ["Congo", "Congo Brazzaville"], "ci": ["Ivory Coast", "Cote d'Ivoire"],
    "cz": ["Czech Republic"], "mm": ["Burma"], "kp": ["DPRK"], "kr": ["Korea"], "sz": ["Swaziland"], "tl": ["East Timor"],
    "va": ["Vatican", "Vatican City"], "fm": ["Micronesia"], "mk": ["Macedonia"], "ps": ["Palestine"], "bn": ["Brunei"],
    "tr": ["Turkey", "Turkiye"], "nl": ["Holland"], "cv": ["Cape Verde"], "st": ["Sao Tome"], "cf": ["CAR"], "ba": ["Bosnia"],
    "ag": ["Antigua"], "tt": ["Trinidad"], "kn": ["St Kitts and Nevis", "St Kitts"], "vc": ["St Vincent", "St Vincent and the Grenadines"],
    "lc": ["St Lucia"], "gm": ["Gambia"], "bs": ["Bahamas"], "ru": ["Russian Federation"], "ir": ["Persia"], "lk": ["Ceylon"]}
CAP = {"ps": "Ramallah (administrative), East Jerusalem (claimed)", "bo": "Sucre (constitutional), La Paz (seat of government)",
       "sz": "Mbabane (executive), Lobamba (legislative)", "za": "Pretoria, Cape Town, Bloemfontein", "nl": "Amsterdam (seat of government: The Hague)"}
items = []
for c in json.load(open(src, encoding="utf-8")):
    k = c["code"]
    if not ((c.get("iso") and k not in EX) or k == "xk"): continue
    if not os.path.exists(os.path.join(SITE, "data/games/flags", k + ".webp")): continue
    items.append({"n": c["name"], "alts": [c["name"]] + ALTS.get(k, []), "f": k, "cap": CAP.get(k, c["capital"]), "cont": c["continent"]})
json.dump({"items": items}, open(os.path.join(SITE, "data/games/flags.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("flags", len(items))
