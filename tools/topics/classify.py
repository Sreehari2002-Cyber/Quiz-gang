import json, gzip, re, collections, sys
HG = {x["id"] for x in json.load(open("/home/user/anki/hg.json"))}
K = {
 "ent": r"\b(film|films|movie|movies|cinema|actor|actress|director|directed|bollywood|hollywood|tollywood|kollywood|oscar|oscars|academy award|box office|sitcom|tv series|television|netflix|episode|season \d|song|songs|singer|sang|album|band|music|musical|composer|opera|lyric|lyrics|rapper|grammy|soundtrack|anime|cartoon|disney|pixar|marvel|superhero|comic book|web series|reality show|filmfare|bafta|cannes|playback|hbo|sequel|screenplay|screen|star wars|james bond|beatles|guitar|symphony|concert|dance|ballet|theatre|broadway|stand-up|comedian|emmy|youtube|podcast|celebrity|character in|sherlock)\b",
 "art": r"\b(painting|paintings|painter|painted|artist|art|artwork|canvas|museum|gallery|sculpture|sculptor|statue|architect|architecture|architectural|cathedral|temple|mosque|church|palace|monument|fresco|mural|portrait|renaissance|baroque|gothic|impressionis\w*|cubis\w*|surrealis\w*|photograph|photographer|photography|design|designer|fashion|costume|craft|handicraft|pottery|textile|saree|sari|embroidery|weave|tattoo|calligraphy|festival|ritual|tradition|traditional|custom|cuisine|dish|food|recipe|dance form|folk|mythology|myth|deity|god|goddess|unesco)\b",
 "sci": r"\b(science|scientist|physics|physicist|chemistry|chemist|chemical|element|biology|biologist|species|gene|genetic|dna|cell|virus|bacteria|disease|medicine|medical|doctor|vaccine|drug|anatomy|planet|star|galaxy|astronomer|astronomy|nasa|isro|space|telescope|theory|equation|mathematic\w*|theorem|nobel prize in (physics|chemistry|medicine|physiology|economics)|economist|economics|psycholog\w*|sociolog\w*|philosoph\w*|anthropolog\w*|linguistic\w*|evolution|fossil|dinosaur|molecule|atom|electron|energy|climate|ecology|animal|plant|bird|insect|fish|mammal|syndrome|effect|law of|principle)\b",
 "biz": r"\b(company|companies|brand|brands|logo|founder|founded by|ceo|startup|business|corporate|corporation|firm|market|marketing|advertis\w*|ad campaign|slogan|tagline|product|products|bank|banking|stock|shares|ipo|investor|acquired|acquisition|merger|retail|franchise|industry|manufactur\w*|revenue|billion|inc\.?|ltd|tata|reliance|infosys|google|apple|microsoft|amazon|facebook|meta|twitter|software|internet|computer|programming|algorithm|app|smartphone|technology|tech|silicon valley|invention|invented|inventor|patent|car maker|automobile|airline|e-commerce|crypto\w*|bitcoin|ai|artificial intelligence|robot\w*|website|online|digital|startup)\b",
 "lit": r"\b(novel|novels|novelist|author|authored|wrote|writer|written by|book|books|poem|poems|poet|poetry|literature|literary|fiction|character|protagonist|play by|playwright|shakespeare|booker|pulitzer|nobel prize in literature|nobel laureate in literature|epic|saga|verse|chapter|publish\w*|memoir|autobiography|biography|bestseller|magazine|newspaper|journalist|translation|translated|fairy tale|nursery rhyme|detective|tolkien|dickens|tagore|travel|traveller|traveler|tourist|tourism|trip|journey|voyage|hotel|resort|visa|passport|airport|destination|itinerary|backpack\w*|trek|trekking|beach|island getaway|lonely planet|travelogue)\b",
 "spo": r"\b(sport|sports|cricket|cricketer|football|footballer|soccer|fifa|world cup|olympic\w*|tennis|wimbledon|grand slam|golf|golfer|hockey|chess|grandmaster|boxing|boxer|wrestling|wrestler|athlete|athletics|marathon|sprinter|race|racing|formula one|f1|grand prix|nba|basketball|baseball|rugby|badminton|kabaddi|ipl|test match|odi|t20|innings|wicket|batsman|bowler|goal|goals|club|stadium|league|tournament|championship|medal|team|captain|coach|player|players|match|game|games|video game|videogame|nintendo|playstation|xbox|sega|pokemon|mario|board game|card game|puzzle|rubik|esports|kho kho|gilli|carrom|ludo|snakes and ladders|polo|cycling|tour de france|surfing|skiing|swimming|swimmer)\b",
}
DECK = {"IMDb_Top_250": "ent", "Great_Directors": "ent", "Quizzes_ofTV_Movies_Quiz__Sept___Oct_2026__1794213828917": "ent",
        "Business_Company_Qs": "biz", "Greek_Myth": "lit"}
TAG = [(r"sport|cricket|football", "spo"), (r"science|byhookeorbycrookes", "sci"), (r"\barts?\b|art_|culture", "art"), (r"music|entertain|movie|film|imdb|director", "ent"),
       (r"lit|book", "lit"), (r"biz|business|brand|tech", "biz"), (r"food", "art")]
R = {k: re.compile(v, re.I) for k, v in K.items()}
out = collections.defaultdict(list); stat = collections.Counter()
for l in gzip.open("/home/user/anki/candidates.jsonl.gz", "rt"):
    x = json.loads(l)
    if x["id"] in HG: stat["hg"] += 1; continue
    txt = x["q"] + " " + x["a"]
    sc = {k: len(r.findall(txt)) for k, r in R.items()}
    for pat, k in TAG:
        if re.search(pat, str(x.get("tags") or ""), re.I): sc[k] += 3
    if x["deck"] in DECK: sc[DECK[x["deck"]]] += 6
    best = max(sc, key=sc.get); top = sc[best]; second = sorted(sc.values())[-2]
    if top < 3 or top - second < 2: stat["unsure"] += 1; continue
    out[best].append(x["id"]); stat[best] += 1
json.dump(out, open("/home/user/anki/topics/topic_ids.json", "w"))
print(stat)
