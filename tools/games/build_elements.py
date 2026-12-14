"""data/games/elements.json: atomic number, discovery year and name origin for all 118 elements (hand-written, cross-checked
with the etymology column of tdda's elements118.csv). Usage: build_elements.py SITE"""
import json, sys, os
E = """1|Hydrogen|H|1766|Greek "hydro" + "genes": water-former
2|Helium|He|1868|Greek "helios", the Sun (first seen in the Sun's spectrum)
3|Lithium|Li|1817|Greek "lithos", stone
4|Beryllium|Be|1798|the mineral beryl
5|Boron|B|1808|the mineral borax
6|Carbon|C|Ancient|the Latin word for charcoal
7|Nitrogen|N|1772|Greek "nitron" + "genes": nitre-former
8|Oxygen|O|1774|Greek "oxys" + "genes": acid-former
9|Fluorine|F|1886 (isolated)|the mineral fluorite, from Latin "fluere", to flow
10|Neon|Ne|1898|Greek "neos", new
11|Sodium|Na|1807|soda (the symbol Na is from Latin "natrium")
12|Magnesium|Mg|1808 (isolated)|Magnesia, a district of Thessaly in Greece
13|Aluminium|Al|1825|alum, from Latin "alumen"
14|Silicon|Si|1824|Latin "silex", flint
15|Phosphorus|P|1669|Greek "phosphoros", light-bearer
16|Sulfur|S|Ancient|the Latin word for brimstone
17|Chlorine|Cl|1774|Greek "chloros", pale green
18|Argon|Ar|1894|Greek "argos", idle or lazy (it hardly reacts)
19|Potassium|K|1807|potash (the symbol K is from Latin "kalium")
20|Calcium|Ca|1808 (isolated)|Latin "calx", lime
21|Scandium|Sc|1879|Scandinavia
22|Titanium|Ti|1791|the Titans of Greek mythology
23|Vanadium|V|1801|Vanadis, a name of the Norse goddess Freyja
24|Chromium|Cr|1797|Greek "chroma", colour (its compounds are colourful)
25|Manganese|Mn|1774|Latin "magnes", magnet
26|Iron|Fe|Ancient|an Old English word for the metal (the symbol Fe is from Latin "ferrum")
27|Cobalt|Co|1735|German "Kobold", a goblin of the mines
28|Nickel|Ni|1751|a German miners' word for "devil's copper", an ore that looked like copper but gave none
29|Copper|Cu|Ancient|Latin "cuprum", from the island of Cyprus
30|Zinc|Zn|1746 (isolated in Europe)|a German word, probably from "prong" or "tooth" (its jagged crystals)
31|Gallium|Ga|1875|Gallia, Latin for France
32|Germanium|Ge|1886|Germania, Latin for Germany
33|Arsenic|As|c. 1250|Greek "arsenikon", yellow orpiment
34|Selenium|Se|1817|Greek "selene", the Moon
35|Bromine|Br|1826|Greek "bromos", stench
36|Krypton|Kr|1898|Greek "kryptos", hidden
37|Rubidium|Rb|1861|Latin "rubidus", deep red (its spectral lines)
38|Strontium|Sr|1790|Strontian, a village in Scotland
39|Yttrium|Y|1794|Ytterby, a village in Sweden
40|Zirconium|Zr|1789|the mineral zircon
41|Niobium|Nb|1801|Niobe, daughter of Tantalus in Greek mythology
42|Molybdenum|Mo|1778|Greek "molybdos", lead
43|Technetium|Tc|1937|Greek "technetos", artificial (the first man-made element)
44|Ruthenium|Ru|1844|Ruthenia, Latin for Russia
45|Rhodium|Rh|1803|Greek "rhodon", rose (its rose-coloured salts)
46|Palladium|Pd|1803|the asteroid Pallas
47|Silver|Ag|Ancient|an Old English word for the metal (the symbol Ag is from Latin "argentum")
48|Cadmium|Cd|1817|Latin "cadmia", calamine
49|Indium|In|1863|the indigo line in its spectrum
50|Tin|Sn|Ancient|an Old English word for the metal (the symbol Sn is from Latin "stannum")
51|Antimony|Sb|Ancient|a medieval Latin name, of uncertain origin (the symbol Sb is from "stibium")
52|Tellurium|Te|1782|Latin "tellus", the Earth
53|Iodine|I|1811|Greek "iodes", violet (its vapour)
54|Xenon|Xe|1898|Greek "xenos", stranger
55|Caesium|Cs|1860|Latin "caesius", sky blue (its spectral lines)
56|Barium|Ba|1774 (isolated 1808)|Greek "barys", heavy
57|Lanthanum|La|1839|Greek "lanthanein", to lie hidden
58|Cerium|Ce|1803|the dwarf planet Ceres
59|Praseodymium|Pr|1885|Greek "prasios didymos", green twin
60|Neodymium|Nd|1885|Greek "neos didymos", new twin
61|Promethium|Pm|1945|Prometheus, the Titan who stole fire from the gods
62|Samarium|Sm|1879|the mineral samarskite, after mining official Vasili Samarsky-Bykhovets
63|Europium|Eu|1901|Europe
64|Gadolinium|Gd|1880|the mineral gadolinite, after chemist Johan Gadolin
65|Terbium|Tb|1843|Ytterby, a village in Sweden
66|Dysprosium|Dy|1886|Greek "dysprositos", hard to get at
67|Holmium|Ho|1878|Holmia, Latin for Stockholm
68|Erbium|Er|1843|Ytterby, a village in Sweden
69|Thulium|Tm|1879|Thule, the mythical far north (Scandinavia)
70|Ytterbium|Yb|1878|Ytterby, a village in Sweden
71|Lutetium|Lu|1907|Lutetia, Latin for Paris
72|Hafnium|Hf|1923|Hafnia, Latin for Copenhagen
73|Tantalum|Ta|1802|Tantalus, from Greek mythology
74|Tungsten|W|1783|Swedish for "heavy stone" (the symbol W is from "wolfram")
75|Rhenium|Re|1925|Rhenus, Latin for the river Rhine
76|Osmium|Os|1803|Greek "osme", smell
77|Iridium|Ir|1803|Iris, Greek goddess of the rainbow (its colourful salts)
78|Platinum|Pt|1735|Spanish "platina", little silver
79|Gold|Au|Ancient|an Old English word for the metal (the symbol Au is from Latin "aurum")
80|Mercury|Hg|Ancient|the Roman messenger god and the planet named after him (the symbol Hg is from Greek "hydrargyrum", liquid silver)
81|Thallium|Tl|1861|Greek "thallos", green shoot (its green spectral line)
82|Lead|Pb|Ancient|an Old English word for the metal (the symbol Pb is from Latin "plumbum")
83|Bismuth|Bi|1753 (shown to be an element)|an old German miners' word, perhaps "white mass"
84|Polonium|Po|1898|Poland, Marie Curie's homeland
85|Astatine|At|1940|Greek "astatos", unstable
86|Radon|Rn|1899|radium, which gives it off
87|Francium|Fr|1939|France
88|Radium|Ra|1898|Latin "radius", ray
89|Actinium|Ac|1899|Greek "aktis", ray
90|Thorium|Th|1829|Thor, Norse god of thunder
91|Protactinium|Pa|1913|Greek "protos", first, plus actinium (it decays into actinium)
92|Uranium|U|1789|the planet Uranus
93|Neptunium|Np|1940|the planet Neptune
94|Plutonium|Pu|1940|the dwarf planet Pluto
95|Americium|Am|1944|the Americas
96|Curium|Cm|1944|Marie and Pierre Curie
97|Berkelium|Bk|1949|Berkeley, California
98|Californium|Cf|1950|California
99|Einsteinium|Es|1952|Albert Einstein
100|Fermium|Fm|1952|Enrico Fermi
101|Mendelevium|Md|1955|Dmitri Mendeleev, who drew up the periodic table
102|Nobelium|No|1966|Alfred Nobel
103|Lawrencium|Lr|1961|Ernest Lawrence, inventor of the cyclotron
104|Rutherfordium|Rf|1969|Ernest Rutherford
105|Dubnium|Db|1970|Dubna, a science town in Russia
106|Seaborgium|Sg|1974|Glenn T. Seaborg
107|Bohrium|Bh|1981|Niels Bohr
108|Hassium|Hs|1984|Hesse (Latin "Hassia"), a German state
109|Meitnerium|Mt|1982|Lise Meitner
110|Darmstadtium|Ds|1994|Darmstadt, Germany
111|Roentgenium|Rg|1994|Wilhelm Röntgen, discoverer of X-rays
112|Copernicium|Cn|1996|Nicolaus Copernicus
113|Nihonium|Nh|2004|Nihon, Japan
114|Flerovium|Fl|1999|the Flerov Laboratory in Dubna, after physicist Georgy Flyorov
115|Moscovium|Mc|2003|Moscow Oblast, Russia
116|Livermorium|Lv|2000|Lawrence Livermore National Laboratory, California
117|Tennessine|Ts|2010|Tennessee
118|Oganesson|Og|2002|physicist Yuri Oganessian"""
ALT = {"Aluminium": ["Aluminum"], "Sulfur": ["Sulphur"], "Caesium": ["Cesium"], "Roentgenium": ["Rontgenium"]}
items = []
for line in E.splitlines():
    z, n, sym, yr, why = line.split("|")
    items.append({"z": int(z), "n": n, "s": sym, "y": yr, "why": why, "alts": [n] + ALT.get(n, [])})
assert [x["z"] for x in items] == list(range(1, 119))
json.dump({"items": items}, open(os.path.join(sys.argv[1], "data/games/elements.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("elements", len(items))
