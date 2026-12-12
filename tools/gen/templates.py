"""Question templates. Each query must bind ?s (subject), ?o (answer) and ?sl (sitelinks of ?s).
Other ?vars may be used in the text as {var}. Answers sharing the same (template, s, text vars) are
merged: any of them is accepted."""

SOV = "?c wdt:P31 wd:Q3624078. FILTER NOT EXISTS { ?c wdt:P31 wd:Q3024240 }"

T = []


def t(id, cat, text, query, kind="entity", group=True, per_country=False, qlever=False):
    T.append(dict(id=id, cat=cat, text=text, query=query, kind=kind, group=group, per_country=per_country, qlever=qlever))


# ---------------- GEOGRAPHY ----------------
t("country_capital", "geography", "What is the capital of {s}?", f"""
SELECT ?s ?o ?sl WHERE {{ {SOV.replace('?c', '?s')} ?s wdt:P36 ?o; wikibase:sitelinks ?sl. }}""")

t("capital_country", "geography", "{s} is the capital of which country?", f"""
SELECT ?s ?o ?sl WHERE {{ {SOV.replace('?c', '?o')} ?o wdt:P36 ?s. ?s wikibase:sitelinks ?sl. }}""")

t("country_currency", "geography", "What is the official currency of {s}?", f"""
SELECT ?s ?o ?sl WHERE {{ {SOV.replace('?c', '?s')} ?s wdt:P38 ?o; wikibase:sitelinks ?sl. }}""")

t("country_language", "geography", "Name an official language of {s}.", f"""
SELECT ?s ?o ?sl WHERE {{ {SOV.replace('?c', '?s')} ?s wdt:P37 ?o; wikibase:sitelinks ?sl. }}""")

t("country_border", "geography", "Name a country that shares a land border with {s}.", f"""
SELECT ?s ?o ?sl WHERE {{ {SOV.replace('?c', '?s')} ?s wdt:P47 ?o; wikibase:sitelinks ?sl. {SOV.replace('?c', '?o')} }}""")

t("country_highest", "geography", "What is the highest point (mountain or peak) in {s}?", f"""
SELECT ?s ?o ?sl WHERE {{ {SOV.replace('?c', '?s')} ?s wdt:P610 ?o; wikibase:sitelinks ?sl. }}""")

# first-level divisions of sovereign countries
t("region_capital", "geography", "What is the capital of {s}, a state/province of {c}?", f"""
SELECT ?s ?o ?sl ?c WHERE {{ {SOV} ?c wdt:P150 ?s. ?s wdt:P36 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 12) }}""")

t("region_country", "geography", "{s} is a state/province/region of which country?", f"""
SELECT ?s ?o ?sl WHERE {{ {SOV.replace('?c', '?o')} ?o wdt:P150 ?s. ?s wikibase:sitelinks ?sl. FILTER(?sl >= 20) }}""")

t("regioncap_region", "geography", "{s} is the capital of which state/province of {c}?", f"""
SELECT ?s ?o ?sl ?c WHERE {{ {SOV} ?c wdt:P150 ?o. ?o wdt:P36 ?s. ?s wikibase:sitelinks ?sl. ?o wikibase:sitelinks ?osl.
 FILTER(?osl >= 15) FILTER(?s != ?c) }}""")

CITY_TYPES = "wd:Q515 wd:Q1549591 wd:Q1637706 wd:Q200250 wd:Q5119 wd:Q15284 wd:Q1093829 wd:Q3957 wd:Q22865"
t("city_country", "geography", "In which country is the city of {s}?", f"""
SELECT DISTINCT ?s ?o ?sl ?t WHERE {{ {SOV.replace("?c", "?o")} ?s wdt:P17 ?o;  wdt:P1082 ?pop; wikibase:sitelinks ?sl.
 ?s wdt:P31 ?t. FILTER(?pop >= 80000 && ?sl >= 15) }}""", qlever=True)

t("city_region", "geography", "The city of {s} ({c}) is in which state/province/region?", f"""
SELECT DISTINCT ?s ?o ?sl ?c ?t WHERE {{ {SOV} ?c wdt:P150 ?o. ?s wdt:P131 ?o; wdt:P1082 ?pop; wikibase:sitelinks ?sl.
 ?s wdt:P31 ?t. FILTER(?pop >= 50000 && ?sl >= 10) FILTER NOT EXISTS {{ ?o wdt:P36 ?s }} }}""", qlever=True)

t("city_region2", "geography", "The city of {s} ({c}) is in which state/province/region?", f"""
SELECT DISTINCT ?s ?o ?sl ?c ?t WHERE {{ {SOV} ?c wdt:P150 ?o. ?mid wdt:P131 ?o. ?s wdt:P131 ?mid; wdt:P1082 ?pop; wikibase:sitelinks ?sl.
 ?s wdt:P31 ?t. FILTER(?pop >= 50000 && ?sl >= 10) FILTER NOT EXISTS {{ ?o wdt:P36 ?s }} }}""", qlever=True)

t("india_district", "geography", "The district of {s} is in which Indian state or union territory?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q1149652; wdt:P131 ?o; wikibase:sitelinks ?sl. wd:Q668 wdt:P150 ?o. }""")

t("us_county", "geography", "{s} is in which US state?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q47168; wdt:P131 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q35657. FILTER(?sl >= 25) }""")

t("river_country", "geography", "Name a country the river {s} flows through.", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q4022; wdt:P17 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q3624078. FILTER(?sl >= 15) }""")

t("river_mouth", "geography", "Into which river, lake or sea does the river {s} flow?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q4022; wdt:P403 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 20) }""")

t("mountain_country", "geography", "In which country is the mountain {s}? (name one if it is on a border)", """
SELECT ?s ?o ?sl WHERE { VALUES ?t { wd:Q8502 wd:Q8072 wd:Q207326 } ?s wdt:P31 ?t; wdt:P17 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q3624078. FILTER(?sl >= 12) }""")

t("mountain_range", "geography", "Which mountain range is {s} part of?", """
SELECT ?s ?o ?sl WHERE { VALUES ?t { wd:Q8502 wd:Q8072 wd:Q207326 } ?s wdt:P31 ?t; wdt:P4552 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 15) }""")

t("lake_country", "geography", "In which country is {s}? (name one if it is shared)", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q23397; wdt:P17 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q3624078. FILTER(?sl >= 12) }""")

t("island_country", "geography", "Which country does the island {s} belong to? (name one if it is shared)", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q23442; wdt:P17 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q3624078. FILTER(?sl >= 15) }""")

t("whs_country", "geography", "In which country is the UNESCO World Heritage Site \"{s}\"?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P1435 wd:Q9259; wdt:P17 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q3624078. FILTER(?sl >= 8) }""")

t("park_country", "geography", "In which country is {s}?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q46169; wdt:P17 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q3624078. FILTER(?sl >= 12) }""")

t("desert_country", "geography", "Name a country where the {s} is found.", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q8514; wdt:P17 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q3624078. FILTER(?sl >= 10) }""")

t("waterfall_country", "geography", "In which country is the waterfall {s}?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q34038; wdt:P17 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q3624078. FILTER(?sl >= 10) }""")

t("landmark_city", "geography", "In which city is the landmark {s}?", """
SELECT ?s ?o ?sl WHERE { VALUES ?t { wd:Q4989906 wd:Q12518 wd:Q16560 wd:Q2977 wd:Q32815 wd:Q44539 wd:Q33506 wd:Q570116 wd:Q11303 wd:Q483453 }
 ?s wdt:P31 ?t; wdt:P131 ?o; wikibase:sitelinks ?sl. ?o wdt:P31/wdt:P279? wd:Q515. FILTER(?sl >= 25) }""")

t("airport_city", "geography", "Which city is served by {s}?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q644371; wdt:P931 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 25) }""")

# ---------------- HISTORY ----------------
# heads of state / government with terms
for prop, nm in (("P1906", "hos"), ("P1313", "hog")):
    t("office_" + nm, "history", "Who held the office of {pos} from {y1} to {y2}?", f"""
SELECT ?s ?o ?sl ?pos ?y1 ?y2 WHERE {{ ?c wdt:{prop} ?pos. ?o p:P39 ?st. ?st ps:P39 ?pos; pq:P580 ?a; pq:P582 ?b.
 ?o wikibase:sitelinks ?sl. BIND(?st AS ?s) BIND(YEAR(?a) AS ?y1) BIND(YEAR(?b) AS ?y2) FILTER(?sl >= 12) }}""")

# monarchs (positions that are subclasses of monarch-like roles)
t("office_monarch", "history", "Who reigned as {pos} from {y1} to {y2}?", """
SELECT ?s ?o ?sl ?pos ?y1 ?y2 WHERE { VALUES ?m { wd:Q116 wd:Q12097 wd:Q39018 wd:Q166382 wd:Q37110 wd:Q2304859 wd:Q484170 wd:Q1097498 wd:Q133485 }
 ?pos wdt:P279 ?m. ?o p:P39 ?st. ?st ps:P39 ?pos; pq:P580 ?a; pq:P582 ?b. ?o wikibase:sitelinks ?sl.
 BIND(?st AS ?s) BIND(YEAR(?a) AS ?y1) BIND(YEAR(?b) AS ?y2) FILTER(?sl >= 15) }""")

t("ruler_dynasty", "history", "To which dynasty or royal house did {s} belong?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q5; wdt:P53 ?o; wikibase:sitelinks ?sl. ?s wdt:P39 ?pos. ?pos wdt:P279* wd:Q116. FILTER(?sl >= 30) }""")

t("battle_year", "history", "In which year was the {s} fought?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q178561; wikibase:sitelinks ?sl. { ?s wdt:P585 ?o } UNION { ?s wdt:P580 ?o } FILTER(?sl >= 10) }""", kind="year")

t("battle_country", "history", "In which present-day country did the {s} take place?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q178561; wdt:P17 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q3624078. FILTER(?sl >= 8) }""")

t("battle_war", "history", "The {s} was part of which war?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q178561; wdt:P361 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q198. FILTER(?sl >= 10) }""")

t("battle_commander", "history", "Name a commander who led forces at the {s}.", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q178561; wdt:P4791 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 12) }""")

t("war_start", "history", "In which year did the {s} begin?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q198; wdt:P580 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 15) }""", kind="year")

t("war_end", "history", "In which year did the {s} end?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q198; wdt:P582 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 20) }""", kind="year")

t("treaty_year", "history", "In which year was the {s} signed?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q131569; wikibase:sitelinks ?sl. { ?s wdt:P585 ?o } UNION { ?s wdt:P571 ?o } FILTER(?sl >= 10) }""", kind="year")

t("revolution_year", "history", "In which year did the {s} begin?", """
SELECT ?s ?o ?sl WHERE { VALUES ?t { wd:Q10931 wd:Q124734 wd:Q45382 wd:Q2223653 wd:Q49773 } ?s wdt:P31 ?t; wikibase:sitelinks ?sl.
 { ?s wdt:P580 ?o } UNION { ?s wdt:P585 ?o } FILTER(?sl >= 12) }""", kind="year")

t("histstate_capital", "history", "What was the capital of the {s}?", """
SELECT ?s ?o ?sl WHERE { VALUES ?t { wd:Q3024240 wd:Q48349 wd:Q417175 wd:Q1250464 } ?s wdt:P31 ?t; wdt:P36 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 15) }""")

t("histstate_end", "history", "In which year did the {s} come to an end?", """
SELECT ?s ?o ?sl WHERE { VALUES ?t { wd:Q3024240 wd:Q48349 wd:Q417175 wd:Q1250464 } ?s wdt:P31 ?t; wdt:P576 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 25) }""", kind="year")

t("histstate_founder", "history", "Who founded the {s}?", """
SELECT ?s ?o ?sl WHERE { VALUES ?t { wd:Q3024240 wd:Q48349 wd:Q417175 wd:Q1250464 wd:Q164950 } ?s wdt:P31 ?t; wdt:P112 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 12) }""")

t("dynasty_founder", "history", "Who founded the {s}?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q164950; wdt:P112 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 10) }""")

t("country_founded", "history", "In which year was the present-day state of {s} established (or gained independence)?", f"""
SELECT ?s ?o ?sl WHERE {{ {SOV.replace('?c', '?s')} ?s wdt:P571 ?o; wikibase:sitelinks ?sl. }}""", kind="year")

t("ancient_city_country", "history", "The ancient city or site of {s} is in which present-day country?", """
SELECT ?s ?o ?sl WHERE { VALUES ?t { wd:Q15661340 wd:Q839954 wd:Q109607 } ?s wdt:P31 ?t; wdt:P17 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q3624078. FILTER(?sl >= 12) }""")

t("assassin", "history", "Who killed or assassinated {s}?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q5; wdt:P157 ?o; wikibase:sitelinks ?sl. ?o wdt:P31 wd:Q5. FILTER(?sl >= 20) }""")

t("leader_spouse", "history", "Who was the spouse of {s}?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q5; wdt:P26 ?o; wikibase:sitelinks ?sl; wdt:P39 ?pos. ?o wikibase:sitelinks ?osl.
 { ?c wdt:P1906 ?pos } UNION { ?c wdt:P1313 ?pos } UNION { ?pos wdt:P279 wd:Q116 } FILTER(?sl >= 40 && ?osl >= 20) }""")

t("leader_father", "history", "Who was the father of {s}?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q5; wdt:P22 ?o; wikibase:sitelinks ?sl; wdt:P39 ?pos. ?o wikibase:sitelinks ?osl.
 { ?c wdt:P1906 ?pos } UNION { ?pos wdt:P279 wd:Q116 } FILTER(?sl >= 30 && ?osl >= 15) }""")

t("leader_country_birth", "history", "In which present-day country was {s} born?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q5; wdt:P19 ?b; wikibase:sitelinks ?sl; wdt:P39 ?pos. ?b wdt:P17 ?o. ?o wdt:P31 wd:Q3624078.
 { ?c wdt:P1906 ?pos } UNION { ?c wdt:P1313 ?pos } UNION { ?pos wdt:P279 wd:Q116 } FILTER(?sl >= 50) }""")

t("explorer_birth", "history", "In which present-day country was the explorer {s} born?", """
SELECT ?s ?o ?sl WHERE { ?s wdt:P31 wd:Q5; wdt:P106 wd:Q11900058; wdt:P19 ?b; wikibase:sitelinks ?sl. ?b wdt:P17 ?o. ?o wdt:P31 wd:Q3624078. FILTER(?sl >= 25) }""")

t("event_year", "history", "In which year did the {s} happen?", """
SELECT ?s ?o ?sl WHERE { VALUES ?t { wd:Q3839081 wd:Q8065 wd:Q168983 wd:Q178706 wd:Q1190554 wd:Q3199915 wd:Q13418847 wd:Q2001676 wd:Q25906438 wd:Q171558 }
 ?s wdt:P31 ?t; wdt:P585 ?o; wikibase:sitelinks ?sl. FILTER(?sl >= 20) }""", kind="year")
