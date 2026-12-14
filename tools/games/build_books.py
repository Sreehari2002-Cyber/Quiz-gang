"""data/games/books.json from tools/games/books.tsv (title, author, year, story in our own words). Usage: build_books.py SITE"""
import json, sys, os, re, unicodedata
SITE = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
STOP = set("the a an of and in to on for from with at by into my is are were be under now".split())
ALTS = {"Nineteen Eighty-Four": ["1984"], "In Search of Lost Time": ["Remembrance of Things Past", "A la recherche du temps perdu"],
    "The Stranger": ["The Outsider", "L'Etranger"], "Strange Case of Dr Jekyll and Mr Hyde": ["Dr Jekyll and Mr Hyde", "Jekyll and Hyde"],
    "Adventures of Huckleberry Finn": ["Huckleberry Finn", "Huck Finn"], "The Adventures of Tom Sawyer": ["Tom Sawyer"],
    "Alice's Adventures in Wonderland": ["Alice in Wonderland"], "One Thousand and One Nights": ["Arabian Nights", "1001 Nights"],
    "Godaan": ["Godan"], "Aadujeevitham": ["Goat Days", "Aadu Jeevitham"], "Khasakkinte Itihasam": ["The Legends of Khasak"],
    "Randamoozham": ["Second Turn", "Bhima: Lone Warrior"], "Balyakalasakhi": ["Childhood Friend"], "Dream of the Red Chamber": ["The Story of the Stone"],
    "Oedipus Rex": ["Oedipus the King", "Oedipus"], "The Good Soldier Švejk": ["The Good Soldier Schweik", "Svejk", "Schweik"],
    "Les Fleurs du mal": ["The Flowers of Evil"], "The Red and the Black": ["Le Rouge et le Noir"], "Dangerous Liaisons": ["Les Liaisons dangereuses"],
    "Twenty Thousand Leagues Under the Seas": ["Twenty Thousand Leagues Under the Sea", "20000 Leagues Under the Sea"],
    "Around the World in Eighty Days": ["Around the World in 80 Days"], "Mahabharata": ["The Mahabharata"], "Ramayana": ["The Ramayana"],
    "The Epic of Gilgamesh": ["Gilgamesh"], "Fathers and Sons": ["Fathers and Children"], "Le Morte d'Arthur": ["Morte d'Arthur", "Le Morte Darthur"],
    "Tristram Shandy": ["The Life and Opinions of Tristram Shandy"], "Tom Jones": ["The History of Tom Jones"], "The Communist Manifesto": ["Manifesto of the Communist Party"],
    "Harry Potter and the Philosopher's Stone": ["Harry Potter and the Sorcerer's Stone"], "The Lion, the Witch and the Wardrobe": ["Narnia"],
    "The Wonderful Wizard of Oz": ["The Wizard of Oz", "Wizard of Oz"], "Pinocchio": ["The Adventures of Pinocchio"], "Ficciones": ["Fictions"],
    "The Discovery of India": ["Discovery of India"], "The Story of My Experiments with Truth": ["My Experiments with Truth", "An Autobiography"],
    "Palace Walk": ["Cairo Trilogy"], "The Divine Comedy": ["Divina Commedia", "Inferno"], "Pather Panchali": ["Song of the Little Road"],
    "Wings of Fire": [], "Meditations": [], "Shahnameh": ["Shahnama", "The Book of Kings"], "Catch-22": ["Catch 22"], "Slaughterhouse-Five": ["Slaughterhouse 5"],
    "Fahrenheit 451": ["Fahrenheit"]}
def words(t):
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()
    return {w for w in re.findall(r"[a-z0-9]+", t) if w not in STOP and len(w) > 2}
items, bad = [], []
for line in open(os.path.join(here, "books.tsv"), encoding="utf-8"):
    if not line.strip(): continue
    n, a, y, p = line.rstrip("\n").split("\t")
    leak = words(n) & words(p)
    if leak: bad.append((n, leak))
    alts = [n] + ALTS.get(n, [])
    if n.lower().startswith("the "): alts.append(n[4:])
    items.append({"n": n, "a": a, "y": y, "p": p, "alts": list(dict.fromkeys(alts))})
for b in bad: print("title word in story:", b)
assert len({x["n"] for x in items}) == len(items), "duplicate titles"
json.dump({"items": items}, open(os.path.join(SITE, "data/games/books.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("books", len(items))
