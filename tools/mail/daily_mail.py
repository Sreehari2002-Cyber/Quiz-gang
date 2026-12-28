"""Daily Magellan emails (run by .github/workflows/daily-mail.yml).

  python3 tools/mail/daily_mail.py live      9:00 AM IST: today's quiz is live
  python3 tools/mail/daily_mail.py results   10:00 AM IST: your score in the quiz that closed at 9:00 AM + its top 3

Secrets (repo Settings > Secrets and variables > Actions):
  GMAIL_USER          the Gmail address that sends the mail
  GMAIL_APP_PASSWORD  a Gmail app password for that address (not the normal password)
  PLAYER_EMAILS       Name:email pairs, comma separated, e.g. Vahid:v@x.com,Jameer:j@y.com
Scores are read from Firestore over its public REST API (reads are open, as on the site).
Set DRY_RUN=1 to print the emails instead of sending them.
"""
import calendar, json, math, os, re, smtplib, sys, time, urllib.request
from email.message import EmailMessage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
SITE = "https://sreehari2002-cyber.github.io/Quiz-gang/"
PLAYERS = ["Vahid", "Jameer", "Akhil", "Ameen", "Nadeem", "Sreehari"]
DAY0 = calendar.timegm((2026, 12, 13, 3, 30, 0))  # 9:00 AM IST on 13 Dec 2026 is day 0 (same as app.js)
FULL_SECS, MAX_PTS, SECONDS = 30, 10, 60
FLAT_FROM = 14   # from Sun 27 Dec 2026: 10 minutes for the whole set, 10 points per right answer whatever the time

app = open(os.path.join(ROOT, "app.js"), encoding="utf-8").read()
cfg = open(os.path.join(ROOT, "config.js"), encoding="utf-8").read()
API_KEY = re.search(r'apiKey:\s*"([^"]+)"', cfg).group(1)
PROJECT = re.search(r'projectId:\s*"([^"]+)"', cfg).group(1)
RESET_DAYS = [int(x) for x in re.search(r"const RESET_DAYS = \[([^\]]*)\]", app).group(1).split(",") if x.strip()]
GRANTS = [(a, int(k)) for a, k in re.findall(r'\{\s*attempt:\s*"([^"]+)",\s*k:\s*(\d+)', app.split("const GRANTS = [", 1)[1].split("];", 1)[0])]

def points_for(secs): return int(max(0, MAX_PTS - max(0, math.ceil((secs - FULL_SECS) / 5))))
def ordinal(n): return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"
TOPICS = {"hg": "History & Geography", "ent": "Entertainment", "art": "Art & Culture", "sci": "Science & Social Sciences",
          "biz": "Business & Technology", "lit": "Literature & Travel", "spo": "Sports & Games"}
WEEK_TOPICS = ["ent", "hg", "art", "sci", "biz", "lit", "spo"]  # Sunday ... Saturday (day 0 is a Sunday)
TOPICS_FROM = 2
def topic_of(d): return "hg" if d < TOPICS_FROM else WEEK_TOPICS[d % 7]
def topic_run(d): return sum(1 for k in range(TOPICS_FROM, d) if topic_of(k) == topic_of(d))
def old_set(d): return d + sum(1 for r in RESET_DAYS if r <= d)
def set_of(d):  # same as setOf() in app.js
    if d < TOPICS_FROM: return old_set(d)
    return old_set(TOPICS_FROM - 1) + 1 + topic_run(d) if topic_of(d) == "hg" else f"{topic_of(d)}{topic_run(d)}"

def val(v):
    if "stringValue" in v: return v["stringValue"]
    if "integerValue" in v: return int(v["integerValue"])
    if "doubleValue" in v: d = v["doubleValue"]; return int(d) if d == int(d) else d
    if "booleanValue" in v: return v["booleanValue"]
    if "arrayValue" in v: return [val(x) for x in v["arrayValue"].get("values", [])]
    if "mapValue" in v: return {k: val(x) for k, x in v["mapValue"].get("fields", {}).items()}
    return None

def docs(coll):
    out, token = [], ""
    while True:
        url = (f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/{coll}"
               f"?pageSize=300&key={API_KEY}" + (f"&pageToken={token}" if token else ""))
        d = json.load(urllib.request.urlopen(url, timeout=30))
        for x in d.get("documents", []):
            o = {k: val(v) for k, v in x.get("fields", {}).items()}; o["id"] = x["name"].rsplit("/", 1)[1]; out.append(o)
        token = d.get("nextPageToken")
        if not token: return out

def score(at, accepted, claims=()):
    """Same rule as the site: accepted appeals and hand grants pay the points their time earned."""
    if not at.get("pts"): return (at.get("score") or 0) * MAX_PTS, sum(1 for o in at.get("ok", []) if o)
    ok, pts, secs = list(at["ok"]), list(at["pts"]), at.get("secs") or []
    flat = at.get("day", 0) >= FLAT_FROM
    t = lambda k: MAX_PTS if flat else points_for(secs[k] if k < len(secs) and secs[k] is not None else SECONDS)
    for k in range(len(ok)):
        if ok[k] and (flat or not pts[k]): pts[k] = t(k)
        if not ok[k] and (at["id"], k) in accepted: ok[k] = True; pts[k] = t(k)
    for k in {int(c["k"]) for c in claims}:  # answers the player marked wrong themselves
        cs = [c for c in claims if int(c["k"]) == k]
        whole = any(c.get("box") is None for c in cs)
        ok[k] = False; pts[k] = 0 if whole else round(pts[k] * max(0, 1 - len(cs) / cs[0]["of"]), 1)
    return sum(pts), sum(1 for o in ok if o)

def send(to, subject, body):
    if os.environ.get("DRY_RUN"):
        print(f"--- To: {to}\nSubject: {subject}\n\n{body}\n"); return
    m = EmailMessage(); m["From"] = f"Magellan <{os.environ['GMAIL_USER']}>"; m["To"] = to; m["Subject"] = subject
    m.set_content(body)
    with smtplib.SMTP_SSL("smtp.gmail.com", 465) as s:
        s.login(os.environ["GMAIL_USER"], os.environ["GMAIL_APP_PASSWORD"]); s.send_message(m)

def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "live"
    emails = dict(p.split(":", 1) for p in re.split(r"[,\n]+", os.environ.get("PLAYER_EMAILS", "")) if ":" in p)
    emails = {k.strip(): v.strip() for k, v in emails.items() if k.strip() in PLAYERS and "@" in v}
    if not emails or (not os.environ.get("DRY_RUN") and not (os.environ.get("GMAIL_USER") and os.environ.get("GMAIL_APP_PASSWORD"))):
        print("Email secrets are not set yet, nothing sent."); return
    day = max(0, int((time.time() - DAY0) // 86400))
    date = time.strftime("%a %d %b", time.gmtime(DAY0 + day * 86400 + 5.5 * 3600))
    if mode == "live":
        for p, to in emails.items():
            send(to, f"Magellan Day {day + 1} is live: {TOPICS[topic_of(day)]}",
                 f"Hi {p},\n\nToday's quiz (Day {day + 1}, {date}, {TOPICS[topic_of(day)]}) is live now: 10 questions, {"10 minutes for the whole set" if day >= FLAT_FROM else "60 seconds each"}.\n"
                 f"It's open until 9:00 AM tomorrow.\n\nPlay here: {SITE}\n\nMagellan")
        return
    day -= 1  # results are for the quiz that closed at 9:00 AM today
    if day < 0: print("No finished quiz yet."); return
    date = time.strftime("%a %d %b", time.gmtime(DAY0 + day * 86400 + 5.5 * 3600))
    s = set_of(day)
    appeals = docs("appeals")
    accepted = {(a.get("attempt"), int(a.get("k", -1))) for a in appeals if a.get("status") == "accepted"} | set(GRANTS)
    decided = {(a["attempt"], int(a["k"])): a.get("decided") or 0 for a in appeals if a.get("status") == "accepted"}
    claims = [c for c in appeals if c.get("own") and not decided.get((c["attempt"], int(c["k"])), 0) > c["ts"]]
    played = {}
    for at in docs("attempts"):
        if at.get("mode") == "daily" and at.get("set") == s and at.get("day") == day and at.get("player") in PLAYERS and at.get("cur", -1) >= 0:
            played[at["player"]] = score(at, accepted, [c for c in claims if c["attempt"] == at["id"] and c["player"] == at["player"]])
    rank = sorted(played.items(), key=lambda x: (-x[1][0], -x[1][1]))
    place = {p: 1 + sum(1 for _, (q, _) in rank if q > pts) for p, (pts, n) in rank}  # equal points share a place
    podium = "\n".join(f"  {ordinal(place[p])}  {p}  {pts} points ({n}/10 right)" for p, (pts, n) in rank if place[p] <= 3) or "  Nobody played."
    for p, to in emails.items():
        if p in played:
            pts, n = played[p]; pos = place[p]
            mine = f"Your score: {pts} out of 100, with {n} of 10 right. You came {ordinal(pos)}{" (tied)" if sum(1 for x in place.values() if x == pos) > 1 else ""} out of {len(rank)} players."
        else:
            mine = "You didn't play this one."
        send(to, f"Magellan Day {day + 1} results",
             f"Hi {p},\n\nDay {day + 1} ({date}, {TOPICS[topic_of(day)]}) closed at 9:00 AM today.\n\n{mine}\n\nTop 3:\n{podium}\n\nToday's quiz is already live: {SITE}\n\nMagellan")

if __name__ == "__main__":
    main()
