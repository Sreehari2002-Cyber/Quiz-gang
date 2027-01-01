import { openStore } from "./store.js?v=20261228g";
import { check, norm, lev } from "./grade.js?v=20261228g";

const PLAYERS = ["Vahid", "Jameer", "Akhil", "Ameen", "Nadeem", "Sreehari"];
// the Moderator doesn't play: they judge appeals (except on hosted quizzes, where the host does) and can see and mark everyone's answers
const MOD = "Moderator";
// Sreehari sets the Paisa Vasooli questions, so he never plays it and isn't on its table
const SETTER = "Sreehari";
const SP_PLAYERS = PLAYERS.filter(x => x !== SETTER);
const PER_QUIZ = 10;
const SECONDS = 60;
// Speed scoring: a correct answer within 30 s earns 10 points, then 1 point less for every
// further 5 seconds (30-35 s: 9 ... 55-60 s: 4). Wrong or no answer: 0.
const FULL_SECS = 30, MAX_PTS = 10;
const pointsFor = secs => Math.max(0, MAX_PTS - Math.max(0, Math.ceil((secs - FULL_SECS) / 5)));
// quizzes saved before speed scoring stored the number correct, so count those as 10 each
const total = a => a.pts ? (a.score || 0) : (a.score || 0) * MAX_PTS;
const outOf = a => a.n * MAX_PTS;
// One clock for the whole quiz, 1 minute per question (10 questions = 10 minutes), to spend as the player likes, and a
// right answer is worth 10 points however long it took. Daily sets have this from Sun 27 Dec 2026 (day 14), Paisa Vasooli
// from Sun 3 Jan 2027 (day 21), hosted quizzes when started from 28 Dec 2026, 1:30 PM IST. Older ones keep their speed points.
const FLAT_FROM = 14, SP_FLAT_FROM = 21, HOSTED_FLAT_FROM = Date.UTC(2026, 11, 28, 8, 0);
const flat = at => !!at && (at.practice ? true : at.mode === "daily" ? at.day >= FLAT_FROM : at.mode === "special" ? at.day >= SP_FLAT_FROM
  : at.mode === "hosted" && at.ts >= HOSTED_FLAT_FROM);
const setSecs = n => n * 60;
const mins = n => `${n} minute${n === 1 ? "" : "s"}`;
// seconds left on a quiz's clock; it starts with the first question and keeps running if the page is closed
const setLeft = at => setSecs(at.n) - Math.max(0, Date.now() - (at.t0 || at.ts)) / 1000;
const clockNote = at => !at || at.done || at.cur < 0 || !flat(at) ? "" : `<p class="fine">${setLeft(at) > 0
  ? `Your clock is still running: ${mmss(Math.ceil(setLeft(at)))} left when this page loaded.` : `Your ${mins(at.n)} ${at.n === 1 ? "is" : "are"} up. Continue to see your score.`}</p>`;
const took = s => s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${Math.floor(s % 60)} s`;
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const $app = document.getElementById("app");
const $who = document.getElementById("who");
let store, meta, names = null;
const shardCache = new Map();

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const me = () => localStorage.getItem("quizgang:me");
// ---------- guests: people outside the crew who open a hosted quiz's link (?q=<quiz id>) ----------
// They see only that quiz: play it, review it, appeal, and its results table. Their account is g-<name>.
const guestHid = new URLSearchParams(location.search).get("q");
const isGuest = p => !!p && p.startsWith("g-");
const NAMES = {};
const dn = p => NAMES[p] || (isGuest(p) ? p.slice(2) : p);
const quizLink = hid => `${location.origin}${location.pathname}?q=${encodeURIComponent(hid)}`;
// the original card text; a closing "Type only ..." line says which part of a multi-part card is asked
// a hosted question can carry bold, italic and underlined parts: fmt = [{ s, e, m }], from offset s to e of the plain text, m some of "biu"
function rich(t, fmt, from = 0, to = t.length) {
  const f = (Array.isArray(fmt) ? fmt : []).filter(r => r.e > from && r.s < to);
  if (!f.length) return esc(t.slice(from, to));
  const cuts = [...new Set([from, to, ...f.flatMap(r => [Math.max(from, r.s), Math.min(to, r.e)])])].sort((x, y) => x - y);
  return cuts.slice(1).map((e, k) => {
    const s = cuts[k], tags = ["b", "i", "u"].filter(m => f.some(r => r.s <= s && r.e >= e && String(r.m).includes(m)));
    return tags.map(m => `<${m}>`).join("") + esc(t.slice(s, e)) + tags.reverse().map(m => `</${m}>`).join("");
  }).join("");
}
// questions are set in bold; one with its own bold parts is set in regular weight so those parts stand out
const fmtCls = fmt => Array.isArray(fmt) && fmt.some(r => String(r.m).includes("b")) ? " fmt" : "";
const qtext = (t, fmt) => {
  t = String(t);
  const m = t.match(/^([\s\S]*?)\n\n(Type (?:only|any|the) [\s\S]*)$/);
  return m ? `${rich(t, fmt, 0, m[1].length)}<span class="ask">${rich(t, fmt, m[1].length + 2)}</span>` : rich(t, fmt);
};
// the question as shown while playing
const qbox = q => `<div class="q${q.q.length > 600 ? " xlong" : q.q.length > 220 ? " long" : ""}${fmtCls(q.fmt)}">${qtext(q.q, q.fmt)}</div>`;
const pics = q => q.img.length ? `<div class="pics">${q.img.map(f => `<img src="${f.startsWith("data:") ? f : "data/img/" + f}" alt="" loading="eager">`).join("")}</div>` : "";
// only daily quizzes count (the older free-play quizzes are ignored)
// and only the set that is currently assigned to that day (a reset retires a set for good)
const daily = a => a.mode === "daily" && a.set === setOf(a.day);

// ---------- question bank ----------
function rng(seed) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// One shared order for everybody. Day d gets questions d*10 .. d*10+9 of it, so the whole gang
// plays the same set. New questions are added as extra "chunks" at the end, so earlier days never change.
let seqCache = null;
function sequence() {
  if (seqCache) return seqCache;
  const out = [];
  meta.chunks.forEach((c, ci) => {
    const r = rng("daily:" + ci + ":" + meta.seed);
    const p = c.slice();
    for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    out.push(...p);
  });
  return (seqCache = out);
}
// A new set unlocks every day at 9:00 AM India time (03:30 UTC). Day 0 is 13 Dec 2026.
const DAY_MS = 86400000;
const DAY0 = Date.UTC(2026, 11, 13, 3, 30);
const today = () => Math.max(0, Math.floor((Date.now() - DAY0) / DAY_MS));
const dayDate = d => new Date(DAY0 + d * DAY_MS + 3 * 3600e3).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
// Days whose set was thrown away and replaced. Each reset moves that day and every later day one
// set further along the shared order, so a retired set of 10 is never shown again.
const RESET_DAYS = [0];
// ---------- a topic for each day of the week (from Tue 15 Dec 2026, day 2) ----------
// Monday stays History & Geography from the original bank; the other days play data/topics/<key>.json
// in file order (Anki card wording as is). Each topic keeps its own count, so sets never repeat.
const TOPICS = { hg: "History & Geography", ent: "Entertainment", art: "Art & Culture", sci: "Science & Social Sciences",
  biz: "Business & Technology", lit: "Literature & Travel", spo: "Sports & Games" };
const WEEK_TOPICS = ["ent", "hg", "art", "sci", "biz", "lit", "spo"];   // Sunday ... Saturday
const TOPIC_ORDER = ["hg", "art", "sci", "biz", "lit", "spo", "ent"];   // Monday first, for the tables
const TOPICS_FROM = 2;
let topicSize = {};
const topicOf = d => d < TOPICS_FROM ? "hg" : WEEK_TOPICS[d % 7];
const topicRun = d => { const t = topicOf(d); let n = 0; for (let k = TOPICS_FROM; k < d; k++) if (topicOf(k) === t) n++; return n; };
const oldSet = d => d + RESET_DAYS.filter(r => r <= d).length;
// the attempt key of day d's set: a number for History & Geography (the old bank), "art0", "art1"... for the others
const setOf = d => d < TOPICS_FROM ? oldSet(d) : topicOf(d) === "hg" ? oldSet(TOPICS_FROM - 1) + 1 + topicRun(d) : `${topicOf(d)}${topicRun(d)}`;
const dayIds = d => {
  const t = topicOf(d), set = setOf(d);
  if (t === "hg") return sequence().slice(set * PER_QUIZ, set * PER_QUIZ + PER_QUIZ);
  const n = topicRun(d) * PER_QUIZ;
  return n + PER_QUIZ <= (topicSize[t] || 0) ? Array.from({ length: PER_QUIZ }, (_, i) => `${t}:${n + i}`) : [];
};
// ---------- questions with several parts (data/parts.json) ----------
// From Wed 16 Dec (day 3), a daily question that asks for two (or more) things is worth an equal share of its
// points per part: 5 + 5 for two parts. On speed-scored days each part loses points with time in the same ratio.
const PARTS_FROM = 3;
let PARTS = {};
// Paisa Vasooli rows and hosted questions carry their own parts (hosted: the key has them, so only once the answers are readable).
const partsFor = (at, q) => !at || !q ? null : at.mode === "daily" ? (at.day >= PARTS_FROM && PARTS[String(q.id)]) || null : q.parts || null;
// how many answer boxes a question gets (a hosted question says how many before its answers are readable)
const boxesFor = (at, q) => (partsFor(at, q) || []).length || (at.mode === "hosted" && q.boxes) || 1;
function partHits(given, parts, one = check) {
  const raw = String(given || "");
  const pieces = raw.split(/\s*(?:\||,|;|\/|&|\n|\band\b)\s*/i).map(x => x.trim()).filter(Boolean);
  const whole = ` ${norm(raw)} `;
  return parts.map(alts => pieces.some(x => one(x, { alts, k: "entity" }, null))
    || alts.some(a => { const n = norm(a); return n.length >= 4 && whole.includes(` ${n} `); }));
}
// from Thu 17 Dec (day 4) a multi-part question gets 30 extra seconds; points keep the same time ratio
// (full points in the first half of the time, then 1 point less per twelfth of it)
const EXTRA_FROM = 4, EXTRA_SECS = 30;
const limitFor = (at, q) => partsFor(at, q) && at.day >= EXTRA_FROM ? SECONDS + EXTRA_SECS : SECONDS;
const ptsIn = (secs, lim = SECONDS) => pointsFor(secs * SECONDS / lim);
// what a fully right answer to a question earned: always 10 with one clock for the quiz, else by speed
const worthOf = (at, secs, lim = SECONDS) => flat(at) ? MAX_PTS : ptsIn(secs, lim);
const partPts = (at, secs, hits, lim = SECONDS) => Math.round(worthOf(at, secs, lim) * hits.filter(Boolean).length / hits.length * 10) / 10;
// a page left open from before the change may have saved speed points
const applyFlat = a => {
  if (!flat(a) || !a.pts) return a;
  const pts = a.ok.map((o, k) => o ? MAX_PTS : a.pts[k]);
  return { ...a, pts, score: Math.round(pts.reduce((x, y) => x + y, 0) * 10) / 10 };
};
// re-mark saved answers to multi-part questions (also fixes answers typed in one box before the boxes existed)
function applyParts(a) {
  if (a.mode !== "daily" || a.day < PARTS_FROM || !a.pts) return a;
  const ids = dayIds(a.day);
  if (!ids.some(id => PARTS[String(id)])) return a;
  const ok = [...a.ok], pts = [...a.pts], hits = [];
  ids.forEach((id, k) => {
    const parts = PARTS[String(id)];
    if (!parts || a.given[k] == null) return;
    const h = partHits(a.given[k], parts);
    hits[k] = h; ok[k] = h.every(Boolean);
    const lim = (a.lim && a.lim[k]) || SECONDS;
    pts[k] = partPts(a, a.secs && a.secs[k] != null ? a.secs[k] : lim, h, lim);
  });
  return { ...a, ok, pts, hits, score: Math.round(pts.reduce((x, y) => x + y, 0) * 10) / 10 };
}
const dayLabel = d => `Day ${d + 1} · ${dayDate(d)} · ${TOPICS[topicOf(d)]}`;
// ---------- Paisa Vasooli: the Sunday special ----------
// Questions are written by the gang and stored in data/special/<sunday date>.json (same row format as the bank).
// It opens on Sunday at 9:00 AM and closes on Monday at 10:00 PM India time. Day 0 (13 Dec 2026) is a Sunday.
const SPECIAL = "Paisa Vasooli";
const SP_OPEN = d => DAY0 + d * DAY_MS;                    // Sunday 9:00 AM IST
const SP_CLOSE = d => SP_OPEN(d) + 37 * 3600e3;            // Monday 10:00 PM IST
const sundayKey = d => new Date(DAY0 + d * DAY_MS).toISOString().slice(0, 10);
const fmtIST = ms => new Date(ms).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", hour: "numeric", minute: "2-digit" });
let specials = null;   // [{ week, day, n, title }]
async function loadSpecials() {
  if (!specials) specials = fetch("data/special/index.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : { weeks: [] })
    .then(j => (j.weeks || []).map(w => ({ ...w, day: Math.round((Date.parse(w.week + "T03:30:00Z") - DAY0) / DAY_MS) })))
    .catch(() => []);
  return specials;
}
const spState = w => Date.now() < SP_OPEN(w.day) ? "soon" : Date.now() < SP_CLOSE(w.day) ? "open" : "closed";
const spCache = new Map();
async function specialQuestions(week) {
  if (!spCache.has(week)) spCache.set(week, fetch(`data/special/${week}.json`, { cache: "no-cache" }).then(r => r.json())
    .then(rows => rows.map(([q, a, alts, k, c, d, img, parts], id) => ({ id, q, a, alts, k, c, d, img: img || [], parts: parts || null }))));
  return spCache.get(week);
}
const special = a => a.mode === "special";
const untilNext = () => {
  const ms = DAY0 + (today() + 1) * DAY_MS - Date.now();
  const h = Math.floor(ms / 3600e3), m = Math.floor(ms % 3600e3 / 60e3);
  return h ? `${h} h ${m} min` : `${m} min`;
};
async function shard(i) {
  if (!shardCache.has(i)) shardCache.set(i, fetch(`data/q/${i}.json?v=${meta.n}h`).then(r => r.json()));
  return shardCache.get(i);
}
const topicCache = new Map();
// some cards open with their category on a line of its own, which the label above the question already says
const noCat = (q, c) => { const k = q.indexOf("\n"); return k > 0 && q.slice(0, k).trim().toLowerCase() === String(c).toLowerCase() ? q.slice(k + 1).trimStart() : q; };
async function question(id) {
  if (typeof id === "string") {
    const [t, i] = id.split(":");
    if (!topicCache.has(t)) topicCache.set(t, fetch(`data/topics/${t}.json?v=${topicSize[t]}a`).then(r => r.json()));
    const [q, a, alts, k, c, d, img, full] = (await topicCache.get(t))[+i];
    return { id, q: noCat(q, c), a, alts, k, c, d, img: img || [], full };
  }
  const rows = await shard(Math.floor(id / meta.shard));
  const [q, a, alts, k, c, d, img, full] = rows[id % meta.shard];
  return { id, q: noCat(q, c), a, alts, k, c, d, img: img || [], full };
}
const dayQuestions = d => Promise.all(dayIds(d).map(question));
const quizQuestions = at => at.mode === "hosted" ? hostedQuestions(at.hid) : special(at) ? specialQuestions(at.week) : dayQuestions(at.day);
const atLabel = at => at.mode === "hosted" ? `${hostedTitle(at.hid)}` : special(at) ? `${SPECIAL} · ${dayDate(at.day)}` : `Day ${at.day + 1} · ${dayDate(at.day)}`;
async function loadNames() {
  if (!names) names = fetch(`data/names.json?v=${meta.n}o`).then(r => r.json()).then(a => new Set(a)).catch(() => new Set());
  return names;
}

// ---------- screens ----------
const cat = c => c ? `<span class="tag">${c === "geography" ? "Geography" : c === "history" ? "History" : esc(c)}</span>` : "";
// a player's initial on their own colour
const mono = (p, cls = "") => `<span class="mono m${isGuest(p) ? 6 : (PLAYERS.indexOf(p) + 7) % 7}${cls ? " " + cls : ""}" aria-hidden="true">${esc(dn(p)[0].toUpperCase())}</span>`;
const CROWN = `<svg class="crown" viewBox="0 0 24 24" role="img" aria-label="Last week's champion"><title>Last week's champion</title><path d="M3 7.5l4.6 4L12 4.5l4.4 7 4.6-4L19 18H5z" fill="currentColor"/></svg>`;
// the poster panel: a flat colour field with the day's artwork (art/<key>.svg, drawn by tools/design/build_art.py)
const poster = (key, inner, { art = true, cls = "" } = {}) => `<section class="hero poster f-${key}${art ? "" : " no-art"}${cls ? " " + cls : ""}"><div class="poster-text">${inner}</div>${art ? `<div class="poster-art"><img src="art/${key}.svg" alt=""></div>` : ""}</section>`;
const atKey = at => at.mode === "hosted" ? "host" : special(at) ? "pv" : topicOf(at.day);
// one square per question: full points, some points, none
const marks = at => `<div class="marks" role="img" aria-label="${at.ok.filter(Boolean).length} of ${at.n} right">${at.ok.map((o, k) => `<i class="${o ? (at.pts && at.pts[k] < MAX_PTS ? "part" : "full") : at.pts && at.pts[k] > 0 ? "part" : ""}"></i>`).join("")}</div>`;
function alertBox(msg) {
  const d = document.createElement("div"); d.className = "notice"; d.textContent = msg; $app.prepend(d);
}
function header() {
  document.body.dataset.page = ""; document.body.dataset.topic = "";
  const p = me();
  $who.innerHTML = p ? `${mono(p)}<span class="who-name">${esc(dn(p))}</span><button class="link" id="sw">Switch</button>` : "";
  const lb = document.getElementById("lb");
  lb.hidden = !p || p === MOD || !!guestHid || isGuest(p);
  lb.onclick = () => leaderboard();
  if (p) document.getElementById("sw").onclick = async () => { localStorage.removeItem("quizgang:me"); await store.auth.signOut(); pick(); };
}
// light / dark toggle (the choice is remembered on this device)
const SUN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>`;
const MOON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>`;
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]').content = t === "dark" ? "#101217" : "#ffffff";
  const b = document.getElementById("theme");
  b.innerHTML = t === "dark" ? SUN : MOON;
  b.title = b.ariaLabel = t === "dark" ? "Switch to light mode" : "Switch to dark mode";
}
setTheme(document.documentElement.dataset.theme || "light");
document.getElementById("theme").onclick = () => {
  const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("magellan:theme", t); setTheme(t);
};
const loading = (t = "Loading…") => { $app.innerHTML = `<p class="loading">${t}</p>`; };

// sign-in screens: Magellan's route on a globe beside the form
function entry(html) {
  document.body.dataset.page = "entry";
  $app.innerHTML = `<div class="entry"><div class="entry-art"><img src="art/globe.svg" alt="A globe with Magellan's route from Spain around South America into the Pacific"></div><div class="entry-main">${html}</div></div>`;
}
function pick() {
  header();
  if (guestHid) return guestPick();
  entry(`<section class="hero">
      <h1>Who's on deck?</h1>
      <p class="lede">Ten questions a day, a new topic every day, and the same set for the whole crew.</p>
    </section>
    <div class="crew">${PLAYERS.map(p => `<button class="crew-btn" data-p="${p}">${mono(p)}<span>${p}</span></button>`).join("")}</div>
    ${store.shared ? `<p class="fine">Each name is locked with a 4-digit PIN. The first PIN typed for a name becomes its PIN.</p>` : ""}
    <p class="fine mod-link"><button class="link" data-p="${MOD}">Moderator sign-in</button></p>`);
  $app.querySelectorAll("[data-p]").forEach(b => b.onclick = () => store.shared ? pinScreen(b.dataset.p) : choose(b.dataset.p));
}
const choose = p => { localStorage.setItem("quizgang:me", p); home(); };

function pinScreen(p) {
  entry(`<section class="hero">
      ${mono(p, "lg")}
      <h1>${esc(p)}</h1>
      <p class="lede">Enter your 4-digit PIN. First time here? The PIN you type now becomes yours, so remember it.</p>
    </section>
    <form id="f" class="pin-form" autocomplete="off">
      <input type="password" id="pin" class="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="····" aria-label="PIN">
      <p id="msg" class="err" role="alert"></p>
      <div class="actions"><button type="submit" class="btn" id="ok">Continue</button><button type="button" class="btn ghost" id="back">Back</button></div>
    </form>`);
  const $pin = document.getElementById("pin"), $msg = document.getElementById("msg"), $ok = document.getElementById("ok");
  $pin.focus();
  $pin.oninput = () => { $pin.value = $pin.value.replace(/\D/g, "").slice(0, 4); };
  document.getElementById("back").onclick = pick;
  document.getElementById("f").onsubmit = async e => {
    e.preventDefault();
    if (!/^\d{4}$/.test($pin.value)) { $msg.textContent = "The PIN must be exactly 4 digits."; return; }
    $ok.disabled = true; $msg.textContent = "";
    try {
      const r = await store.auth.signIn(p, $pin.value);
      if (r === "wrong") { $msg.textContent = `That's not the PIN for ${p}.`; $pin.value = ""; $pin.focus(); $ok.disabled = false; return; }
      if (r === "created") {
        entry(`<section class="hero">${mono(p, "lg")}<h1>PIN saved</h1>
          <p class="lede">${esc(p)} is yours now. Use the same PIN when you sign in on another phone or browser.</p>
          <div class="actions"><button class="btn" id="go2">Continue</button></div></section>`);
        document.getElementById("go2").onclick = () => choose(p);
        return;
      }
      choose(p);
    } catch (err) {
      $ok.disabled = false;
      $msg.textContent = err.code === "auth/too-many-requests" ? "Too many tries. Wait a few minutes and try again." : `Couldn't sign in (${err.code || err.message}).`;
    }
  };
}

// accepted appeals turn a wrong answer right, with the points it would have earned
// (also repairs an answer that was marked right but saved with 0 points, e.g. Jameer's "Kiwi" on 13 Dec)
// answers Sreehari (the organiser) has ruled correct by hand; they work like accepted appeals
const GRANTS = [
  { attempt: "set-1-Nadeem", k: 8, note: "Indus treaty" },   // 13 Dec, Indus Waters Treaty
];
const grantsFor = list => { const appeals = list.filter(x => !x.own); return [...appeals, ...GRANTS.filter(g => !appeals.some(x => x.attempt === g.attempt && x.k === g.k))
  .map(g => ({ ...g, id: `grant-${g.attempt}-${g.k}`, status: "accepted", by: "Sreehari", grant: true }))]; };
// "My answer is wrong": a player gives up the points of an answer the checker let through. Nobody decides it; it counts at once.
// These sit in the appeals collection with own: true (the Firestore rules let a player create one there, only in their own name).
// box = which answer box of a question with several answers (null = the whole question), of = how many of them were right.
const claimsFrom = list => list.filter(x => x.own);
const claimedBoxes = (at, k) => (at.claimed || []).filter(c => c.k === k).map(c => c.box);
function withClaims(at, appeals, claims) {
  // the Moderator or host accepting an appeal made after the claim puts the points back
  const mine = claims.filter(c => c.attempt === at.id && c.player === at.player && at.pts && at.pts[c.k] > 0
    && !appeals.some(x => x.attempt === at.id && x.k === c.k && x.status === "accepted" && x.decided > c.ts));
  if (!mine.length) return at;
  const ok = [...at.ok], pts = [...at.pts];
  for (const k of new Set(mine.map(c => c.k))) {
    const cs = mine.filter(c => c.k === k), whole = cs.some(c => c.box == null);
    ok[k] = false;
    pts[k] = whole ? 0 : Math.round(at.pts[k] * Math.max(0, 1 - cs.length / cs[0].of) * 10) / 10;
  }
  return { ...at, ok, pts, claimed: mine, base: at, score: Math.round(pts.reduce((s, v) => s + v, 0) * 10) / 10 };
}
// base = the attempt before its claims, so going over it again starts from the same place
const withAppeals = (at, appeals, claims) => { const a = withRulings(at.base || at, appeals); return withClaims(a, appeals, claims); };
function withRulings(at, appeals) {
  const won = appeals.filter(x => x.attempt === at.id && x.status === "accepted" && !at.ok[x.k]);
  const unpaid = at.pts ? at.ok.map((o, k) => o && !at.pts[k] ? k : -1).filter(k => k >= 0) : [];
  if ((!won.length && !unpaid.length) || !at.pts) return at;
  const ok = [...at.ok], pts = [...at.pts], given = [...at.given], secs = at.secs ? [...at.secs] : at.secs;
  for (const x of won) { if (x.as) given[x.k] = x.as; if (x.secs != null && secs) secs[x.k] = x.secs; }
  const timed = k => { const lim = (at.lim && at.lim[k]) || SECONDS; return worthOf(at, secs && secs[k] != null ? secs[k] : lim, lim); };
  for (const k of unpaid) pts[k] = timed(k);
  for (const x of won) { ok[x.k] = true; pts[x.k] = timed(x.k); }
  return { ...at, ok, pts, given, secs, score: Math.round(pts.reduce((s, v) => s + v, 0) * 10) / 10 };
}
// One table for every quiz (daily sets and Paisa Vasooli): total points, plus "D" (distinctive answer) for each question
// that only one player got right (needs at least two players on that quiz).
function stats(attempts, players = PLAYERS) {
  const by = Object.fromEntries(players.map(p => [p, { p, n: 0, sum: 0, u: 0, r: 0 }]));
  const groups = new Map();
  for (const a of attempts) {
    if (!by[a.player] || a.cur < 0) continue;
    const s = by[a.player];
    s.n++; s.sum += total(a); s.r += a.ok.filter(Boolean).length;
    const key = a.mode === "hosted" ? "h-" + a.hid : special(a) ? "pv-" + a.week : "d-" + a.day;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    for (let k = 0; k < list[0].n; k++) {
      const right = list.filter(a => a.ok[k]);
      if (right.length === 1) by[right[0].player].u++;
    }
  }
  return Object.values(by).sort((x, y) => (y.n > 0) - (x.n > 0) || y.sum - x.sum || y.u - x.u);
}

// a leaderboard table: rank, name (tap for stats), quizzes played, distinctive answers, total points
const scoreBar = (v, top) => `<i class="bar" aria-hidden="true"><i style="width:${top > 0 ? Math.max(0, Math.min(100, Math.round(100 * v / top))) : 0}%"></i></i>`;
const whoCell = (p, name, dec, v, top) => `<td class="pl">${mono(p)}<span class="pl-n">${name}${dec}${scoreBar(v, top)}</span></td>`;
const ledgerTable = (rs, p, dec = () => "", o = {}) => `<table class="ledger">
        <thead><tr><th></th><th>Player</th>${o.one ? "" : `<th class="num">Played</th>`}${o.right ? `<th class="num" title="Questions answered right">Right</th>` : ""}<th class="num" title="Distinctive answers: questions only this player got right">D</th><th class="num">Points</th></tr></thead>
        <tbody>${rs.map((r, i) => `<tr class="${r.p === p ? "me" : ""}"><td class="rank">${r.n ? i + 1 : ""}</td>${whoCell(r.p, guestHid || isGuest(r.p) ? `<span class="name">${esc(dn(r.p))}</span>` : `<button class="link name" data-stats="${esc(r.p)}">${esc(r.p)}</button>`, dec(r.p), r.sum, Math.max(...rs.map(x => x.sum)))}${o.one ? "" : `<td class="num">${r.n || "–"}</td>`}${o.right ? `<td class="num">${r.n ? r.r : "–"}</td>` : ""}<td class="num u">${r.n && r.u ? `${r.u}D` : "–"}</td><td class="num avg">${r.n ? Math.round(r.sum * 10) / 10 : "–"}</td></tr>`).join("")}</tbody>
      </table>`;
// winners of every finished week (Sunday to Saturday, daily sets only); equal top points share the win
function weekWinners(attempts, d) {
  const out = [];
  for (let w = 0; w < weekOf(d); w++) {
    const rs = stats(attempts.filter(a => weekOf(a.day) === w && a.cur >= 0));
    if (!rs.length || !rs[0].n || !rs[0].sum) continue;
    out.push({ w, pts: rs[0].sum, names: rs.filter(r => r.n && r.sum === rs[0].sum).map(r => r.p) });
  }
  return out;
}
const crownFor = (attempts, d) => {
  const last = weekWinners(attempts, d).find(x => x.w === weekOf(d) - 1);
  return last ? last.names : [];
};

const icon = d => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  daily: icon(`<circle cx="12" cy="12" r="9"/><path d="M15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3z"/>`),
  pv: icon(`<circle cx="12" cy="12" r="9"/><path d="M8.5 8h7M8.5 11h7M9 8c5 0 5 6 0 6l4.5 3.5"/>`),
  games: icon(`<rect x="3.5" y="3.5" width="7" height="7"/><rect x="13.5" y="13.5" width="7" height="7"/><circle cx="17" cy="7" r="3.5"/><path d="M7 13.5l3.5 7h-7z"/>`),
  host: icon(`<path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19z"/><path d="M14 6.5l3.5 3.5"/>`),
  appeals: icon(`<path d="M12 4v16M7.5 20h9M5 7h14M5 7l-2.5 6.5h5zM19 7l-2.5 6.5h5z"/>`),
  log: icon(`<path d="M5 20V11M12 20V4M19 20v-6"/>`),
  past: icon(`<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4.5V8.5h4"/><path d="M12 8v4.5l3 1.8"/>`),
};

async function home() {
  header();
  const p = me();
  if (!p) return pick();
  if (guestHid) return hostedResults(guestHid);
  if (p === MOD) return modHome();
  loading();
  let attempts, all, weeks, appeals, hosted;
  try {
    ({ all, weeks, appeals, hosted } = await loadAll());
    attempts = all.filter(daily);
  }
  catch (e) {
    $app.innerHTML = `<div class="notice">Can't reach the scoreboard (${esc(e.code || e.message)}). Check your connection.</div><div class="actions"><button class="btn" id="retry">Try again</button></div>`;
    document.getElementById("retry").onclick = home;
    return;
  }
  const d = today();
  const byDay = new Map();
  for (const a of attempts) { if (!byDay.has(a.day)) byDay.set(a.day, []); byDay.get(a.day).push(a); }
  const todays = byDay.get(d) || [];
  const mineToday = todays.find(a => a.player === p);
  const haveSet = dayIds(d).length === PER_QUIZ;
  const played = list => list.filter(a => a.cur >= 0).sort((x, y) => total(y) - total(x));
  const done = mineToday && mineToday.done;

  let hero;
  if (!haveSet) hero = `<h1>The hold is empty.</h1><p class="lede">No questions left for today. More are on the way.</p>`;
  else if (done) hero = `<h1 class="mid">Logged for today, ${esc(p)}.</h1>
      <div class="score"><span class="score-n">${total(mineToday)}</span><span class="score-of">/ ${outOf(mineToday)} points</span></div>
      ${marks(mineToday)}
      <div class="actions"><button class="btn" id="mine">Review your answers</button><button class="btn ghost" id="share-today">Share on WhatsApp</button></div>`;
  else hero = `<h1>Ten questions.<br>One attempt.</h1>
      <div class="actions"><button class="btn" id="${mineToday ? "resume" : "go"}">${mineToday ? "Continue today's set" : "Begin today's set"}</button></div>
      ${clockNote(mineToday)}`;

  // Paisa Vasooli: the current (or next) special, its table and the finished ones
  const spAtt = all.filter(special);
  const spOf = w => spAtt.filter(a => a.week === w.week && a.player !== SETTER);
  const live = weeks.filter(w => spState(w) !== "closed").sort((x, y) => x.day - y.day)[0];
  const closed = weeks.filter(w => spState(w) === "closed").sort((x, y) => y.day - x.day);
  // unfinished quizzes still being played don't count yet
  // weekly table and last week's champion (daily sets only)
  const wk = weekOf(d);
  const weekRows = stats(attempts.filter(a => weekOf(a.day) === wk && (a.done || a.day < d)));
  const champs = crownFor(attempts, d);
  let spHero = "";
  if (live) {
    const mine = spOf(live).find(a => a.player === p), st = spState(live);
    const btn = p === SETTER ? `<p class="fine">You set this one, so you don't play it.</p>
          <div class="actions"><button class="btn ghost" id="sp-setter">See questions and answers</button></div>`
      : st === "soon" ? `<p class="fine">Opens ${fmtIST(SP_OPEN(live.day))}.</p>`
      : mine && mine.done ? `<div class="score"><span class="score-n">${total(mine)}</span><span class="score-of">/ ${outOf(mine)} points</span></div>
          <div class="actions"><button class="btn ghost" id="sp-mine">Review your answers</button></div>`
      : `<div class="actions"><button class="btn" id="${mine ? "sp-resume" : "sp-go"}">${mine ? `Continue ${SPECIAL}` : `Begin ${SPECIAL}`}</button></div>${clockNote(mine)}`;
    spHero = poster("pv", `<div class="kicker">${dayDate(live.day)} to ${fmtIST(SP_CLOSE(live.day)).split(",")[0]}</div>
      <h1 class="special-t">${SPECIAL}</h1>
      <p class="lede">${live.title ? esc(live.title) + ". " : ""}${live.n} questions written by the gang. ${live.day >= SP_FLAT_FROM ? `All on one page, ${mins(live.n)} on the clock, 10 points for every right answer. ` : ""}One attempt${st === "open" ? `, closes <b>${fmtIST(SP_CLOSE(live.day))}</b>` : ""}.</p>
      ${btn}
      ${st === "open" ? othersLine(spOf(live).filter(a => a.done), mine) : ""}`);
  }
  const spTable = closed.length ? `
    <section class="special-table">
      <h2>Past ${SPECIAL}</h2>
      ${closed.length ? `<ul class="voyages">${closed.map(w => {
        const list = spOf(w), mine = list.find(a => a.player === p);
        const others = played(list).filter(a => a !== mine).map(a => `${esc(a.player)} ${total(a)}`).join(" · ");
        return `<li><button class="voyage" data-sp="${w.week}">
          <img class="v-art" src="art/pv.svg" alt=""><span class="v-date">${dayDate(w.day)}<span class="v-topic">${w.title ? esc(w.title) : SPECIAL}</span></span>
          <span class="v-body">${mine && mine.cur >= 0 ? `<b>You ${total(mine)}</b>` : missedHtml({ mode: "special", week: w.week }, SETTER)}${others ? `<span class="muted"> · ${others}</span>` : ""}</span>
          <span class="v-go">${mine && mine.cur >= 0 ? "Review →" : missedGo(SETTER)}</span></button></li>`;
      }).join("")}</ul>` : ""}
    </section>` : "";
  const past = [];
  for (let k = d - 1; k >= 0 && past.length < 60; k--) past.push(k);
  const appealsHtml = judgeList(appeals, p);
  const openAppeals = appeals.filter(x => x.player === p && x.status === "open").length + toJudge(appeals, p).length;
  const hostedOpen = hosted.filter(h => hostedState(h) === "open" && h.host !== p && !all.some(a => a.mode === "hosted" && a.hid === h.id && a.player === p && a.done)).length;
  const spLive = live && spState(live) === "open" && p !== SETTER && !(spOf(live).find(a => a.player === p) || {}).done;
  const PANES = [
    ["daily", "Daily quiz", done ? "" : haveSet ? "1" : ""],
    ["pv", SPECIAL, spLive ? "1" : ""],
    ["games", "Games", ""],
    ["host", "Host a quiz", hostedOpen ? String(hostedOpen) : ""],
    ["appeals", "Appeals", openAppeals ? String(openAppeals) : ""],
    ["log", "Today's log", ""],
    ["past", "Past voyages", ""],
  ];
  // the week at a glance: each day's topic with this player's score; finished days open their review
  const weekStrip = `<section class="week"><h2>This week</h2><ol>${Array.from({ length: 7 }, (_, i) => {
    const k = weekFirst(wk) + i, a = (byDay.get(k) || []).find(x => x.player === p && x.cur >= 0), key = topicOf(k);
    const what = k > d ? "" : a && (a.done || k < d) ? `<b>${total(a)}</b>` : k === d ? "Today" : "Missed";
    const [wd] = dayDate(k).split(",");
    const inner = `<img src="art/${key}.svg" alt=""><span class="wk-d">${wd}</span><span class="wk-t">${TOPICS[key]}</span><span class="wk-s">${what}</span>`;
    return `<li class="${k > d ? "next" : k === d ? "now" : ""}">${k < d ? `<button data-day="${k}" aria-label="${dayDate(k)}, ${TOPICS[key]}, review">${inner}</button>` : `<div>${inner}</div>`}</li>`;
  }).join("")}</ol></section>`;
  let pane = sessionStorage.getItem("magellan:pane") || "daily";
  if (!PANES.some(x => x[0] === pane)) pane = "daily";
  document.body.dataset.page = "home";
  $app.innerHTML = `<div class="homegrid">
    <nav class="hometabs" role="tablist" aria-label="Sections">${PANES.map(([k, label, badge]) => `<button class="htab t-${k}" role="tab" data-pane="${k}" aria-selected="${k === pane}">${ICONS[k]}<span>${esc(label)}</span>${badge ? `<i class="hbadge">${badge}</i>` : ""}</button>`).join("")}</nav>
    <div class="panes">
    <div class="pane t-daily" data-p="daily">
    ${poster(topicOf(d), `<div class="kicker">${dayLabel(d)}</div>
      ${hero}`)}
    <section class="brief">
      <ul class="rules">
        ${d >= FLAT_FROM ? `<li><b>${setSecs(PER_QUIZ) / 60} min</b> for all ten questions on one page, in any order. The clock keeps running if you leave</li>
        <li><b>10 pts</b> for every right answer, however long it takes</li>` : `<li><b>${SECONDS} s</b> per question</li>
        <li><b>10 pts</b> if right within 30 s, then 1 less every 5 s</li>`}
        <li><b>Spelling</b> forgiven, surnames accepted</li>
      </ul>
      <p class="fine">Next set in <b>${untilNext()}</b>, at 9:00 AM.${store.shared ? "" : ` <span class="err">Test mode: scores stay on this device.</span>`}</p>
    </section>
    <section class="install remind" id="remind" hidden></section>
    ${weekStrip}
    ${installBox()}
    </div>
    <div class="pane t-pv" data-p="pv">${spHero || poster("pv", `<div class="kicker">Sunday special</div><h1 class="special-t">${SPECIAL}</h1><p class="lede">The next one opens on Sunday at 9:00 AM and closes on Monday at 10:00 PM.</p>`)}${spTable}</div>
    <div class="pane t-games" data-p="games">${gamesBox()}</div>
    <div class="pane t-host" data-p="host">${hostedBox(all, hosted, p)}</div>
    <div class="pane t-appeals" data-p="appeals">${appealsHtml || `<section><h2>Your appeals</h2><p class="muted">No appeals yet. After a quiz, tap "Appeal" on any answer you think was marked wrong, and the Moderator will decide. In a hosted quiz, the host decides.</p></section>`}</div>
    <div class="pane t-log" data-p="log">
    <section>
      <h2>Today's log</h2>
      ${played(todays).length ? `<ol class="log">${played(todays).map(a => `<li class="${a.player === p ? "me" : ""}">${mono(a.player)}<span class="pl-n">${esc(a.player)}${scoreBar(a.done ? total(a) : 0, outOf(a))}</span><span class="num">${a.done ? total(a) : `<span class="muted">sailing…</span>`}</span></li>`).join("")}</ol>`
        : `<p class="muted">Nobody has played today's set yet.</p>`}
    </section>
    </div>
    <div class="pane t-past" data-p="past">
    <section>
      <h2>Past voyages</h2>
      ${past.length ? `<ul class="voyages">${past.map(k => {
        const list = byDay.get(k) || [], mine = list.find(a => a.player === p);
        const others = played(list).filter(a => a !== mine).map(a => `${esc(a.player)} ${total(a)}`).join(" · ");
        return `<li><button class="voyage" data-day="${k}">
          <img class="v-art" src="art/${topicOf(k)}.svg" alt=""><span class="v-date">${dayDate(k)}<span class="v-topic">Day ${k + 1} · ${TOPICS[topicOf(k)]}</span></span>
          <span class="v-body">${mine && mine.cur >= 0 ? `<b>You ${total(mine)}</b>` : missedHtml({ mode: "daily", day: k }, null)}${others ? `<span class="muted"> · ${others}</span>` : ""}</span>
          <span class="v-go">${mine && mine.cur >= 0 ? "Review →" : missedGo(null)}</span></button></li>`;
      }).join("")}</ul>` : `<p class="muted">The first set is today. From tomorrow, every finished set appears here with its answers, even if you missed it.</p>`}
    </section>
    </div>
    </div></div>`;
  const showPane = k => {
    sessionStorage.setItem("magellan:pane", k);
    $app.querySelectorAll(".htab").forEach(b => b.setAttribute("aria-selected", b.dataset.pane === k));
    $app.querySelectorAll(".pane").forEach(x => x.hidden = x.dataset.p !== k);
    const t = $app.querySelector(`.htab[data-pane="${k}"]`); if (t && t.scrollIntoView) t.scrollIntoView({ block: "nearest", inline: "center" });
  };
  $app.querySelectorAll(".htab").forEach(b => b.onclick = () => { showPane(b.dataset.pane); window.scrollTo(0, 0); });
  showPane(pane);
  const go = document.getElementById("go"), re = document.getElementById("resume"), mn = document.getElementById("mine");
  if (go) go.onclick = async () => {
    go.disabled = true;
    try { play(await store.startDaily(p, d, PER_QUIZ, { bank: meta.bank, set: setOf(d), topic: topicOf(d),
      start: topicOf(d) === "hg" ? setOf(d) * PER_QUIZ : topicRun(d) * PER_QUIZ })); }
    catch (e) { go.disabled = false; alertBox(`Couldn't start the quiz (${e.code || e.message}). Check your connection and try again.`); }
  };
  if (re) re.onclick = () => play(mineToday);
  wireHosted(all, hosted, p);
  const fc = document.getElementById("cards");
  if (fc) fc.onclick = () => flashcards(all, p);
  $app.querySelectorAll("[data-game]").forEach(b => b.onclick = () => game(b.dataset.game));
  wireRules(p, home);
  if (live) {
    const mine = spOf(live).find(a => a.player === p);
    const sg = document.getElementById("sp-go"), sr = document.getElementById("sp-resume"), sm = document.getElementById("sp-mine");
    if (sg) sg.onclick = async () => {
      sg.disabled = true;
      try {
        if (spState(live) !== "open") return home();
        play(await store.startSpecial(p, live.week, live.day, live.n));
      } catch (e) { sg.disabled = false; alertBox(`Couldn't start ${SPECIAL} (${e.code || e.message}). Check your connection and try again.`); }
    };
    if (sr) sr.onclick = () => play(mine);
    const ss = document.getElementById("sp-setter");
    if (ss) ss.onclick = () => reviewDay(live.day, spOf(live), live);
    if (sm) sm.onclick = () => review(mine, null, spOf(live));
  }
  $app.querySelectorAll("[data-sp]").forEach(b => b.onclick = () => {
    const w = weeks.find(x => x.week === b.dataset.sp), list = spOf(w), mine = list.find(a => a.player === p);
    mine && mine.cur >= 0 ? review(mine, null, list) : reviewDay(w.day, list, w);
  });
  if (mn) mn.onclick = () => review(mineToday, null, todays);
  const sh = document.getElementById("share-today");
  if (sh) sh.onclick = () => shareResult(mineToday);
  $app.querySelectorAll("[data-stats]").forEach(b => b.onclick = () => statsPage(b.dataset.stats));
  wireInstall();
  remindBox(p);
  $app.querySelectorAll("[data-day]").forEach(b => b.onclick = () => {
    const k = +b.dataset.day, list = byDay.get(k) || [];
    const mine = list.find(a => a.player === p);
    mine && mine.cur >= 0 ? review(mine, null, list) : reviewDay(k, list);
  });
}

// Leaderboard page: daily standings, the week (this week + weeks won) and Paisa Vasooli
async function leaderboard(tab = "daily") {
  header();
  loading();
  const p = me();
  let data;
  try { data = await loadAll(); }
  catch (e) {
    $app.innerHTML = `<div class="notice">Can't reach the scoreboard (${esc(e.code || e.message)}). Check your connection.</div><div class="actions"><button class="btn" id="retry">Try again</button></div>`;
    document.getElementById("retry").onclick = () => leaderboard(tab);
    return;
  }
  const { all, weeks, hosted } = data, d = today(), wk = weekOf(d);
  const attempts = all.filter(daily);
  const champs = crownFor(attempts, d);
  const deco = name => (champs.includes(name) ? CROWN : "");
  const spAtt = all.filter(special);
  let body;
  if (tab === "weekly") {
    const weekRows = stats(attempts.filter(a => weekOf(a.day) === wk && (a.done || a.day < d)));
    const wins = weekWinners(attempts, d);
    const count = PLAYERS.map(q => ({ q, n: wins.filter(x => x.names.includes(q)).length })).sort((x, y) => y.n - x.n);
    body = `<section>
      <h2>This week · ${dayDate(weekFirst(wk))} to ${dayDate(weekLast(wk))}</h2>
      ${ledgerTable(weekRows, p, deco, { right: true })}
      <p class="fine">Daily sets from Sunday to Saturday. A new week starts every Sunday at 9:00 AM.</p>
    </section>
    <section>
      <h2>Weeks won</h2>
      <table class="ledger">
        <thead><tr><th></th><th>Player</th><th class="num">Weeks won</th></tr></thead>
        <tbody>${count.map(r => `<tr class="${r.q === p ? "me" : ""}"><td class="rank">${r.n ? count.filter(x => x.n > r.n).length + 1 : ""}</td>${whoCell(r.q, `<button class="link name" data-stats="${esc(r.q)}">${esc(r.q)}</button>`, champs.includes(r.q) ? CROWN : "", r.n, count[0].n)}<td class="num avg">${r.n || "–"}</td></tr>`).join("")}</tbody>
      </table>
      ${wins.length ? `<ul class="winners">${wins.slice().reverse().map(x => `<li>Week ${x.w + 1} · ${dayDate(weekFirst(x.w))} to ${dayDate(weekLast(x.w))}: <b>${x.names.map(esc).join(" and ")}</b> with ${x.pts} points</li>`).join("")}</ul>`
        : `<p class="fine">The first week ends on ${dayDate(weekLast(0))}. Its winner is counted here from ${dayDate(weekFirst(1))} at 9:00 AM.</p>`}
      <p class="fine">The player with the most points in a week wins it. Equal points share the win.</p>
    </section>`;
  } else if (tab.startsWith("topics")) {
    const t = tab.split(":")[1] || "all";
    const pool = attempts.filter(a => (a.done || a.day < d) && (t === "all" || topicOf(a.day) === t));
    const chips = [["all", "Overall"], ...TOPIC_ORDER.map(k => [k, TOPICS[k]])];
    body = `<section>
      <div class="chips">${chips.map(([k, label]) => `<button class="chip t-topic-${k}" aria-pressed="${k === t}" data-tab="topics:${k}">${esc(label)}</button>`).join("")}</div>
      <h2>${t === "all" ? "All topics together" : esc(TOPICS[t])}${t === "all" ? "" : ` · ${["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"][WEEK_TOPICS.indexOf(t)]}`}</h2>
      ${ledgerTable(stats(pool), p, deco)}
      <p class="fine">${t === "all" ? "Every daily set of every topic, ranked by total points." : `Only the ${esc(TOPICS[t])} days, ranked by total points.`} <b>D</b> is for distinctive answers. Tap a name for their stats.</p>
    </section>`;
  } else if (tab.startsWith("hosted")) {
    const pick = tab.split(":")[1] || "all";
    const done = hosted.filter(h => hostedState(h) === "closed").sort((x, y) => y.close - x.close);
    const shown = hosted.filter(h => hostedState(h) !== "soon").sort((x, y) => y.open - x.open);
    const filter = `<label class="hfilter"><span class="fine">Show</span>
        <select id="hsel"><option value="all"${pick === "all" ? " selected" : ""}>All closed quizzes together</option>
        ${shown.map(h => `<option value="${esc(h.id)}"${pick === h.id ? " selected" : ""}>${esc(h.title)} · by ${esc(h.host)}${hostedState(h) === "open" ? " · live" : ""}</option>`).join("")}</select></label>`;
    const h = pick === "all" ? null : hosted.find(x => x.id === pick);
    if (h) {
      const st = hostedState(h), closed = st === "closed";
      const mineH = all.find(a => a.mode === "hosted" && a.hid === h.id && a.player === p);
      const list = all.filter(a => a.mode === "hosted" && a.hid === h.id && a.cur >= 0 && a.player !== h.host && !a.pending && (closed || a.done));
      const can = !!h.keys && (closed || p === h.host || (mineH && mineH.done));
      const who = [...new Set([...PLAYERS, ...list.map(a => a.player)])].filter(x => x !== h.host);
      body = `<section>
      ${filter}
      <h2>${esc(h.title)} · ${closed ? "final" : "live"}</h2>
      ${can ? ledgerTable(stats(list, who).filter(r => r.n), p, () => "", { one: true }) : `<p class="muted">Finish this quiz to see its live table.</p>`}
      <p class="fine">By ${esc(h.host)} · ${h.qs.length} questions · ${closed ? `closed ${fmtAt(h.close)}` : `closes ${fmtAt(h.close)}. Players who have finished so far, updated every time you open this page`}. The host doesn't score in their own quiz.</p>
      <div class="actions"><button class="btn ghost" data-hres="${h.id}">${!closed && !(mineH && mineH.done) && p !== h.host ? "Play it" : "Open the quiz"}</button></div>
    </section>`;
    } else {
      const hAtt = all.filter(a => a.mode === "hosted" && a.cur >= 0 && !a.pending && done.some(x => x.id === a.hid && x.host !== a.player));
      const winners = done.map(x => {
        const l = hAtt.filter(a => a.hid === x.id), top = Math.max(0, ...l.map(total));
        return { h: x, n: l.length, top, names: top > 0 ? l.filter(a => total(a) === top).map(a => dn(a.player)) : [] };
      });
      body = `<section>
      ${filter}
      <h2>Hosted quizzes</h2>
      ${ledgerTable(stats(hAtt).filter(r => r.n), p)}
      <p class="fine">Every closed hosted quiz together, ranked by total points. Hosts don't score in their own quiz. Pick a quiz above to see its own table, live while it's open. <b>D</b> is for distinctive answers.</p>
      ${winners.length ? `<ul class="winners">${winners.map(x => `<li><button class="link" data-tab="hosted:${x.h.id}">${esc(x.h.title)}</button> by ${esc(x.h.host)} · closed ${fmtAt(x.h.close)}: ${x.names.length ? `<b>${x.names.map(esc).join(" and ")}</b> with ${x.top} points` : `nobody scored`} (${x.n} played)</li>`).join("")}</ul>` : `<p class="fine">No hosted quiz has closed yet.</p>`}
    </section>`;
    }
  } else if (tab === "special") {
    // every Sunday special counts towards its month (the month of its Sunday); the month's top scorer wins it
    const counted = spAtt.filter(a => a.player !== SETTER && (a.done || weeks.some(w => w.week === a.week && spState(w) === "closed")));
    const monthOf = wk => String(wk).slice(0, 7);
    const monthName = m => new Date(`${m}-15T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
    const nowMonth = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7);
    const months = [...new Set(weeks.map(w => monthOf(w.week)))].sort();
    const curM = months.includes(nowMonth) ? nowMonth : months[months.length - 1] || nowMonth;
    const monthDone = m => m < nowMonth && weeks.filter(w => monthOf(w.week) === m).every(w => spState(w) === "closed");
    const mWins = months.filter(monthDone).map(m => {
      const rs = stats(counted.filter(a => monthOf(a.week) === m), SP_PLAYERS);
      return rs.length && rs[0].n && rs[0].sum ? { m, pts: rs[0].sum, names: rs.filter(r => r.n && r.sum === rs[0].sum).map(r => r.p) } : null;
    }).filter(Boolean);
    const mCount = SP_PLAYERS.map(q => ({ q, n: mWins.filter(x => x.names.includes(q)).length })).sort((x, y) => y.n - x.n);
    const nWeeks = weeks.filter(w => monthOf(w.week) === curM).length;
    body = `<section>
      <h2>${curM === nowMonth ? "This month" : "Latest month"} · ${esc(monthName(curM))}</h2>
      ${ledgerTable(stats(counted.filter(a => monthOf(a.week) === curM), SP_PLAYERS).filter(r => r.n), p, () => "", { right: true })}
      <p class="fine">${nWeeks} Sunday special${nWeeks === 1 ? "" : "s"} in this month so far. The player with the most points across the month's specials wins the month. Equal points share it.</p>
    </section>
    <section>
      <h2>Months won</h2>
      <table class="ledger">
        <thead><tr><th></th><th>Player</th><th class="num">Months won</th></tr></thead>
        <tbody>${mCount.map(r => `<tr class="${r.q === p ? "me" : ""}"><td class="rank">${r.n ? mCount.filter(x => x.n > r.n).length + 1 : ""}</td>${whoCell(r.q, `<button class="link name" data-stats="${esc(r.q)}">${esc(r.q)}</button>`, "", r.n, mCount[0].n)}<td class="num avg">${r.n || "–"}</td></tr>`).join("")}</tbody>
      </table>
      ${mWins.length ? `<ul class="winners">${mWins.slice().reverse().map(x => `<li>${esc(monthName(x.m))}: <b>${x.names.map(esc).join(" and ")}</b> with ${x.pts} points</li>`).join("")}</ul>`
        : `<p class="fine">${esc(monthName(curM))} is the first month. Its winner is counted here once the month's last special closes.</p>`}
    </section>
    <section>
      <h2>All ${SPECIAL}</h2>
      ${ledgerTable(stats(counted, SP_PLAYERS), p, () => "", { right: true })}
      <p class="fine">Every Sunday special together, with its own <b>D</b> (distinctive answers). ${esc(SETTER)} sets the questions, so isn't on these tables.</p>
    </section>`;
  } else {
    // today's set only: finished players ranked by points, anyone still playing listed below
    const todays = attempts.filter(a => a.day === d && a.cur >= 0);
    const fin = todays.filter(a => a.done), dmap = new Map(stats(fin).map(r => [r.p, r.u]));
    const rows = fin.map(a => ({ p: a.player, pts: total(a), right: a.ok.filter(Boolean).length, u: dmap.get(a.player) || 0 }))
      .sort((x, y) => y.pts - x.pts || y.u - x.u);
    const sailing = todays.filter(a => !a.done).map(a => a.player);
    const waiting = PLAYERS.filter(q => !todays.some(a => a.player === q));
    body = `<section>
      <h2>${dayLabel(d)}</h2>
      ${rows.length ? `<table class="ledger">
        <thead><tr><th></th><th>Player</th><th class="num">Right</th><th class="num" title="Distinctive answers: questions only this player got right">D</th><th class="num">Points</th></tr></thead>
        <tbody>${rows.map(r => `<tr class="${r.p === p ? "me" : ""}"><td class="rank">${rows.filter(x => x.pts > r.pts).length + 1}</td>${whoCell(r.p, `<button class="link name" data-stats="${esc(r.p)}">${esc(r.p)}</button>`, deco(r.p), r.pts, 100)}<td class="num">${r.right}/10</td><td class="num u">${r.u ? `${r.u}D` : "–"}</td><td class="num avg">${r.pts}</td></tr>`).join("")}</tbody>
      </table>` : `<p class="muted">Nobody has finished today's quiz yet.</p>`}
      ${sailing.length ? `<p class="fine">Still playing: ${sailing.map(esc).join(", ")}.</p>` : ""}
      ${waiting.length ? `<p class="fine">Not started yet: ${waiting.map(esc).join(", ")}.</p>` : ""}
      <p class="fine">Today's quiz only. It closes and a new one starts at 9:00 AM. <b>D</b> is for distinctive answers: questions only that player got right. ${CROWN} marks last week's champion. Tap a name for their stats.</p>
    </section>`;
  }
  const tabs = [["daily", "Today"], ["weekly", "Weekly"], ["topics", "Topics"], ["hosted", "Hosted"], ["special", SPECIAL]];
  $app.innerHTML = `
    <section class="hero">
      <div class="kicker">Leaderboard</div>
      <h1>Who's leading the fleet</h1>
      <div class="actions"><button class="btn ghost" data-stats="${esc(p)}">Your stats</button></div>
    </section>
    <div class="lbgrid t-lb-${tab.split(":")[0]}">
      <div class="tabs lbtabs" role="tablist">${tabs.map(([k, label]) => `<button class="tab t-lb-${k}" role="tab" aria-selected="${tab.split(":")[0] === k}" data-tab="${k}">${esc(label)}</button>`).join("")}</div>
      <div class="lbbody${tab === "weekly" ? " two" : ""}">${body}</div>
    </div>
    <div class="actions"><button class="btn ghost back" id="back">Back to the deck</button></div>`;
  document.body.dataset.page = "lb";
  $app.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => leaderboard(b.dataset.tab));
  const tabRow = $app.querySelector(".lbtabs"), tabOn = tabRow.querySelector('[aria-selected="true"]');
  tabRow.scrollLeft = tabOn.offsetLeft - (tabRow.clientWidth - tabOn.offsetWidth) / 2;
  const hsel = document.getElementById("hsel"); if (hsel) hsel.onchange = () => leaderboard("hosted:" + hsel.value);
  $app.querySelectorAll("[data-stats]").forEach(b => b.onclick = () => statsPage(b.dataset.stats));
  $app.querySelectorAll("[data-hres]").forEach(b => b.onclick = () => hostedResults(b.dataset.hres));
  document.getElementById("back").onclick = home;
  window.scrollTo(0, 0);
}

// ---------- playing ----------
const play = at => (flat(at) ? sheet(at) : playTimed(at)).catch(async e => {
  await home(); alertBox(`Couldn't open the quiz (${e.code || e.message}). Check your connection and try again.`);
});

// Every question on one page under one clock, answered in any order, with one Submit at the end. Answers are saved as they
// are typed: on this device at once, online a moment later. When the time runs out, whatever is in the boxes is marked.
// at.sheet marks an attempt played this way.
const draftKey = id => `magellan:sheet:${id}`;
const readDraft = at => { try { const d = JSON.parse(localStorage.getItem(draftKey(at.id))); return d && d.t > (at.saved || 0) && d.given.length === at.n ? d.given : null; } catch (e) { return null; } };
// "Paris |  | Rome": a dash for each box left blank
const saidText = g => String(g).split(" | ").length > 1 ? String(g).split(" | ").map(x => x.trim() || "–").join(" | ") : g;
const isBlank = g => !String(g || "").replace(/\|/g, "").trim();
// marks a page of answers; hosted answers stay unmarked until their key can be read (gradeHosted)
function markSheet(at, qs, given, nm) {
  const ok = Array(at.n).fill(false), pts = Array(at.n).fill(0);
  if (at.mode !== "hosted") qs.forEach((q, k) => {
    const parts = partsFor(at, q);
    if (isBlank(given[k])) return;
    if (parts) { const h = partHits(given[k], parts); ok[k] = h.every(Boolean); pts[k] = partPts(at, 0, h); }
    else { ok[k] = check(given[k], q, nm); pts[k] = ok[k] ? MAX_PTS : 0; }
  });
  return { given, ok, pts, score: Math.round(pts.reduce((x, y) => x + y, 0) * 10) / 10 };
}
// A quiz whose clock ran out with the page closed is finished with the answers saved so far. The player's own is closed
// for good; other people's only count as finished here (30 s later, as their clock may differ a little).
async function closeLate(a) {
  if (a.done || a.cur < 0 || !flat(a)) return a;
  const mine = a.player === me();
  if (setLeft(a) > (mine ? -3 : -30)) return a;
  if (!mine) return { ...a, done: true };
  try {
    const draft = readDraft(a);
    let patch = { done: true, cur: a.n - 1 };
    if (draft) patch = { ...patch, ...markSheet(a, a.mode === "hosted" ? [] : await quizQuestions(a), draft, await loadNames()) };
    await store.update(a.id, patch);
    localStorage.removeItem(draftKey(a.id));
    return { ...a, ...patch };
  } catch (e) { return a; }
}
// wait for the pictures (4 seconds at most), so the clock doesn't start on a half-loaded page
const loadPics = qs => Promise.race([new Promise(r => setTimeout(r, 4000)),
  Promise.all(qs.flatMap(q => q.img).map(f => { const im = new Image(); im.src = f.startsWith("data:") ? f : "data/img/" + f; return im.decode().catch(() => {}); }))]);

async function sheet(at) {
  loading("Hoisting the sails…");
  const store = storeFor(at), free = !!at.practice;   // practice has no clock
  at = await store.attempt(at.id).catch(() => null) || at;
  const show = (a, qs) => a.practice ? practiceReview(a) : a.mode === "hosted" ? hostedResults(a.hid, true) : review(a, qs);
  if (at.done) return show(at);
  const [qs, nm] = await Promise.all([quizQuestions(at), loadNames()]);
  await loadPics(qs);
  const n = at.n, start = (at.cur >= 0 && readDraft(at)) || at.given.map(g => g || "");
  // a quiz begun on the older one-question-at-a-time page keeps the answers already given there
  const locked = at.locked || (!at.sheet && at.cur >= 0 ? at.given.map((g, k) => g != null ? k : -1).filter(k => k >= 0) : []);
  const t0 = at.t0 || (at.cur >= 0 ? at.ts : Date.now());
  const first = { cur: 0, t0, sheet: true, locked };
  await store.update(at.id, first);
  at = { ...at, ...first };

  const LIM = setSecs(n), end = free ? Infinity : t0 + LIM * 1000;
  document.body.dataset.page = "play"; document.body.dataset.topic = atKey(at);
  const mixed = mixedCats(qs);
  const box = (q, k) => {
    const m = boxesFor(at, q), vals = m > 1 ? start[k].split(" | ") : [start[k]], off = locked.includes(k);
    return `<div class="boxes">${Array.from({ length: m }, (_, j) => `<input type="text" data-k="${k}" value="${esc(vals[j] || "")}" ${off ? "disabled " : ""}placeholder="${m > 1 ? `Answer ${j + 1}` : "Your answer"}" aria-label="Question ${k + 1}${m > 1 ? `, answer ${j + 1} of ${m}` : ""}" maxlength="200" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next">`).join("")}</div>
      ${m > 1 ? `<p class="parts-note">${m} answers, ${Math.round(MAX_PTS / m * 10) / 10} points each, in the order asked.</p>` : ""}${off ? `<p class="parts-note">Already answered.</p>` : ""}`;
  };
  $app.innerHTML = `<div class="sheet">
      <aside class="sheet-bar">
        <div class="sheet-top"><p class="sheet-n" id="cnt"></p>${free ? "" : `<span class="secs" id="secs" role="timer"></span>`}</div>
        ${free ? "" : `<div class="timer" id="tm"><div></div></div>`}
        <nav class="jump" style="--n:${Math.min(n, 10)}" aria-label="Questions">${qs.map((_, k) => `<button type="button" data-go="${k}">${k + 1}</button>`).join("")}</nav>
        <p class="sheet-s" id="saved"></p>
        <p class="sr" id="say" role="status"></p>
      </aside>
      <form class="sheet-main" id="f" autocomplete="off">
        <header class="sheet-h"><div class="kicker">${free ? "Practice · " : ""}${special(at) ? dayDate(at.day) : at.mode === "hosted" ? `Hosted by ${esc(hostedOf(at.hid).host)}` : `Day ${at.day + 1} · ${dayDate(at.day)}`}</div>
          <h1 class="mid">${special(at) ? SPECIAL : at.mode === "hosted" ? esc(hostedOf(at.hid).title) : TOPICS[topicOf(at.day)]}</h1>
          <p class="fine">${free ? "No clock and no leaderboard. Answers save on this device as you type, so you can leave and finish later." : "Answer in any order. Answers save as you type, and if the time runs out, what you have typed is submitted for you."}</p></header>
        <ol class="sheet-qs">${qs.map((q, k) => `<li class="sq${q.img.length ? " has-pics" : ""}" id="sq-${k}">
          <div class="rev-n">${k + 1}</div>
          <div class="sq-body"><div class="sq-text">${mixed ? cat(q.c) : ""}${qbox(q)}</div>${pics(q)}<div class="sq-ans">${box(q, k)}</div></div></li>`).join("")}</ol>
        <section class="sheet-end"><p id="left" role="status"></p><div class="actions" id="endbtns"><button class="btn" type="button" id="submit">Submit answers</button></div><p class="err" id="serr" role="alert"></p></section>
      </form></div>`;
  window.scrollTo(0, 0);
  const $s = $app.firstElementChild, el = id => $s.querySelector("#" + id);
  const inputs = [...$s.querySelectorAll(".boxes input")], jumps = [...$s.querySelectorAll("[data-go]")];
  const byQ = qs.map((_, k) => inputs.filter(x => +x.dataset.k === k));
  const read = () => byQ.map(b => {
    const v = b.map(x => b.length > 1 ? x.value.replace(/\|/g, "/").trim() : x.value.trim());
    return v.some(Boolean) ? v.join(" | ") : "";
  });
  const goTo = k => { const b = byQ[k].find(x => !x.value.trim()) || byQ[k][0]; b.focus({ preventScroll: true }); el(`sq-${k}`).scrollIntoView({ block: "start", behavior: "smooth" }); };
  let asking = false, over = false, saved = JSON.stringify(at.given.map(g => g || "")), wait = null, tick = null;
  // questions with nothing typed, and questions with any box still empty
  const open = x => !x.disabled && !x.value.trim();   // an answer locked from the older page is final, even when blank
  const empty = k => byQ[k].every(open);
  const blanks = () => byQ.map((b, k) => b.some(open) ? k : -1).filter(k => k >= 0);
  const paint = () => {
    const none = blanks(), nil = none.filter(empty).length;
    byQ.forEach((b, k) => { jumps[k].className = empty(k) ? "" : none.includes(k) ? "part" : "full"; jumps[k].setAttribute("aria-label", `Question ${k + 1}, ${empty(k) ? "blank" : none.includes(k) ? "partly answered" : "answered"}`); });
    el("cnt").innerHTML = `<b>${n - nil}</b> of ${n} answered`;
    el("left").innerHTML = !none.length ? "Every question has an answer." : nil === n ? "Nothing answered yet."
      : `Still blank: ${none.map(k => `<button type="button" class="link" data-go="${k}" aria-label="Go to question ${k + 1}">${k + 1}</button>`).join(" ")}`;
    if (asking && !over) ask(false);
  };
  const ask = on => {
    const m = blanks().length;
    asking = on && m > 0;
    el("endbtns").innerHTML = asking ? `<button class="btn" type="button" id="sure">Submit with ${m} blank</button><button class="btn ghost" type="button" id="keep">Keep answering</button>`
      : `<button class="btn" type="button" id="submit">Submit answers</button>`;
    if (asking) el("sure").focus();
  };
  // online saves, a moment after the last keystroke; the copy on this device is written at once
  const save = async () => {
    clearTimeout(wait);
    const given = read(), now = JSON.stringify(given);
    if (over || now === saved) return;
    saved = now;
    try { await store.update(at.id, { ...markSheet(at, qs, given, nm), saved: Date.now() }); if (saved === now) { el("saved").textContent = "Answers saved"; el("saved").classList.remove("bad"); } }
    catch (e) {
      if (saved === now) saved = "";
      // finished meanwhile in another tab or on another device
      const a = e.code === "permission-denied" && await store.attempt(at.id).catch(() => null);
      if (a && a.done && !over && $s.isConnected) { stop(); return show(a, qs); }
      el("saved").textContent = "Offline: answers are kept on this device"; el("saved").classList.add("bad");
    }
  };
  const off = new AbortController();
  const stop = () => { over = true; clearInterval(tick); clearTimeout(wait); off.abort(); };
  const finish = async timeUp => {
    const given = read();
    localStorage.setItem(draftKey(at.id), JSON.stringify({ t: Date.now(), given }));
    stop(); asking = false;
    inputs.forEach(x => x.disabled = true);
    el("endbtns").innerHTML = `<button class="btn" type="button" id="send" disabled>Submitting…</button>`;
    if (timeUp) el("say").textContent = "Time's up. Submitting your answers.";
    const spent = free ? 0 : Math.round(Math.min(LIM, (Date.now() - t0) / 1000));
    const patch = { ...markSheet(at, qs, given, nm), saved: Date.now(), secs: Array(n).fill(null), spent, done: true, cur: n - 1 };
    const send = async () => {
      let a = { ...at, ...patch };
      try {
        // Firestore waits silently when there is no connection, so stop waiting after 12 seconds and say so
        await Promise.race([store.update(at.id, patch), new Promise((_, no) => setTimeout(() => no(new Error("no connection")), 12000))]);
      } catch (e) {
        const b = await Promise.race([store.attempt(at.id).catch(() => null), new Promise(r => setTimeout(() => r(null), 4000))]);
        if (!b || !b.done) {
          if (!$s.isConnected) return;
          el("serr").textContent = `Couldn't submit yet (${e.code || e.message}). Your answers are safe on this device. Check your connection, then try again.`;
          el("endbtns").innerHTML = `<button class="btn" type="button" id="send">Try again</button>`;
          el("send").onclick = () => { el("send").disabled = true; el("serr").textContent = ""; send(); };
          $s.querySelector(".sheet-end").scrollIntoView({ block: "center" });
          return;
        }
        a = b;
      }
      localStorage.removeItem(draftKey(at.id));
      if (!$s.isConnected) return;
      await show(a, qs);
      window.scrollTo(0, 0);
      if (timeUp) alertBox(`Time's up: your ${mins(n)} ${n === 1 ? "is" : "are"} over. Everything you had typed was submitted.`);
    };
    await send();
  };

  $s.addEventListener("input", () => {
    if (over) return;
    localStorage.setItem(draftKey(at.id), JSON.stringify({ t: Date.now(), given: read() }));
    el("saved").textContent = "Saving…"; clearTimeout(wait); wait = setTimeout(save, 1500);
    paint();
  });
  // Enter moves to the next box and never submits; after the last one it lands on the Submit button
  $s.addEventListener("keydown", e => {
    if (e.key !== "Enter" || !e.target.matches(".boxes input")) return;
    e.preventDefault();
    if (e.isComposing) return;
    const nx = inputs.slice(inputs.indexOf(e.target) + 1).find(x => !x.disabled);
    if (!nx) { e.target.blur(); const b = el("submit"); if (b) b.focus(); return; }
    nx.dataset.k === e.target.dataset.k ? nx.focus() : (nx.focus({ preventScroll: true }), el(`sq-${nx.dataset.k}`).scrollIntoView({ block: "start", behavior: "smooth" }));
  });
  $s.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b || over) return;
    if (b.dataset.go) goTo(+b.dataset.go);
    else if (b.id === "submit") blanks().length ? ask(true) : finish(false);
    else if (b.id === "sure") finish(false);
    else if (b.id === "keep") { ask(false); const none = blanks(); if (none.length) goTo(none[0]); }
  });
  el("f").onsubmit = e => e.preventDefault();
  document.addEventListener("visibilitychange", () => { if (document.hidden) save(); }, { signal: off.signal });
  let told = null;
  const beat = () => {
    if (!$s.isConnected) { save(); stop(); return; }   // left through the header: the clock runs on, closeLate finishes it
    if (free) return;
    const left = Math.max(0, end - Date.now()), s = Math.ceil(left / 1000), tm = el("tm");
    el("secs").textContent = mmss(Math.min(LIM, s));
    tm.firstElementChild.style.width = Math.min(100, left / (LIM * 10)) + "%";
    $s.classList.toggle("low", s <= 60);
    const say = s <= 60 ? "One minute left" : s <= 300 && LIM > 300 ? "Five minutes left" : "";
    if (say && say !== told) { told = say; el("say").textContent = say; }
    if (left <= 0) finish(true);
  };
  paint();
  tick = setInterval(beat, 250); beat();
  save();   // a newer copy from this device goes online
  // on a phone the keyboard would cover the questions, so only computers start in the first empty box
  if (!over && matchMedia("(pointer: fine)").matches) { const f = inputs.find(x => !x.disabled && !x.value.trim()); if (f) f.focus({ preventScroll: true }); }
}

// One question at a time, 60 seconds each: only for quizzes from before the one-clock rule. The last of those is the
// Paisa Vasooli that closes on Mon 28 Dec 2026 at 10 PM, so this can be deleted after that.
async function playTimed(at) {
  loading("Hoisting the sails…");
  const [qs, nm] = await Promise.all([quizQuestions(at), loadNames()]);
  const given = [...at.given], ok = [...at.ok];
  let i = at.cur;
  const pts = at.pts ? [...at.pts] : at.ok.map(x => x ? MAX_PTS : 0), secs = at.secs ? [...at.secs] : Array(at.n).fill(null);
  const lim = at.lim ? [...at.lim] : Array(at.n).fill(SECONDS);
  // a question that was on screen when the page was closed counts as unanswered
  if (i >= 0 && given[i] === null) { given[i] = ""; ok[i] = false; pts[i] = 0; }
  i = i + 1;
  const score = () => Math.round(pts.reduce((s, x) => s + x, 0) * 10) / 10;

  const next = async () => {
    if (i >= at.n) {
      await store.update(at.id, { given, ok, pts, secs, lim, score: score(), done: true, cur: at.n - 1 });
      if (at.mode === "hosted") await hostedResults(at.hid, true);
      else await review({ ...at, given, ok, pts, secs, lim, score: score(), done: true }, qs);
      return;
    }
    const q = qs[i], parts = partsFor(at, q), LIM = limitFor(at, q);
    await store.update(at.id, { cur: i, given, ok, pts, secs, lim, score: score() });
    lim[i] = LIM;
    const end = Date.now() + LIM * 1000;
    $app.innerHTML = `
      <div class="qbar">
        <div class="kicker">${special(at) ? `<span class="sp-k">${SPECIAL}</span>` : ""}${at.mode === "hosted" ? `<span class="sp-k">${esc(hostedTitle(at.hid))}</span>` : ""}Question ${i + 1} <span class="of">of ${at.n}</span></div>
        <div class="qstat"><span class="worth" id="worth">10 pts</span><span class="secs" id="secs">${LIM}</span></div>
      </div>
      <div class="timer" id="tm"><div style="width:100%"></div></div>
      <div class="steps">${Array.from({ length: at.n }, (_, k) => `<span class="${k < i ? (at.mode === "hosted" ? "done" : ok[k] ? "hit" : "miss") : k === i ? "now" : ""}"></span>`).join("")}</div>
      <div class="qgrid${q.img.length ? " has-pics" : ""}"><div class="qmain">
      ${cat(q.c)}
      ${qbox(q)}<div class="qpics">${pics(q)}</div>
      <form id="f" class="answer" autocomplete="off">
        ${parts ? `<p class="parts-note">${parts.length} answers needed, ${Math.round(MAX_PTS / parts.length * 10) / 10} points each. Type one in each box, in the order asked.</p>` : ""}
        ${parts ? parts.map((_, j) => `<input type="text" class="pans" ${j ? "" : `id="ans"`} placeholder="Answer ${j + 1}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="${j === parts.length - 1 ? "send" : "next"}">`).join("")
          : `<input type="text" id="ans" placeholder="Your answer" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send">`}
        <div class="actions"><button class="btn ghost" type="button" id="skip">Pass</button><button class="btn" type="submit">Enter</button></div>
      </form></div></div>`;
    document.body.dataset.page = "play1"; document.body.dataset.topic = atKey(at);
    const $ans = document.getElementById("ans");
    $ans.focus();
    let doneQ = false;
    const submit = async () => {
      if (doneQ) return; doneQ = true; clearInterval(tick);
      const vals = [...$app.querySelectorAll(".pans")].map(x => x.value.trim());
      given[i] = parts ? (vals.some(Boolean) ? vals.join(" | ") : "") : $ans.value.trim();
      secs[i] = Math.min(LIM, Math.round((Date.now() - (end - LIM * 1000)) / 100) / 10);
      if (parts) { const h = partHits(given[i], parts); ok[i] = h.every(Boolean); pts[i] = partPts(at, secs[i], h, LIM); }
      else { ok[i] = at.mode === "hosted" ? false : check(given[i], q, nm); pts[i] = ok[i] ? worthOf(at, secs[i]) : 0; }
      i++;
      next();
    };
    const tick = setInterval(() => {
      const left = Math.max(0, end - Date.now());
      const s = Math.ceil(left / 1000);
      document.getElementById("secs").textContent = s;
      document.getElementById("worth").textContent = `${worthOf(at, LIM - left / 1000, LIM)} pts`;
      const tm = document.getElementById("tm");
      tm.firstChild.style.width = (left / (LIM * 10)) + "%";
      tm.classList.toggle("low", s <= 10);
      if (left <= 0) submit();
    }, 250);
    // an Enter or tap meant for the last question can land on this one: ignore an empty submit in its first 3 s
    const shown = Date.now(), tooSoon = () => Date.now() - shown < 3000 && ![...$app.querySelectorAll(".pans, #ans")].some(x => x.value.trim());
    // Enter in an earlier box moves to the next one
    const boxes = [...$app.querySelectorAll(".pans")];
    boxes.slice(0, -1).forEach((b, j) => b.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); boxes[j + 1].focus(); } }));
    document.getElementById("f").onsubmit = e => { e.preventDefault(); if (!tooSoon()) submit(); };
    document.getElementById("skip").onclick = () => { if (Date.now() - shown < 3000) return; $app.querySelectorAll(".pans, #ans").forEach(x => x.value = ""); submit(); };
  };
  next();
}

const othersLine = (list, skip) => {
  const s = (list || []).filter(a => !(skip && a.id === skip.id) && a.cur >= 0).sort((x, y) => total(y) - total(x))
    .map(a => `${esc(dn(a.player))} <b>${total(a)}</b>`).join(" · ");
  return s ? `<p class="fine">Crew: ${s}</p>` : "";
};
// the asked part in bold; for multi-part cards the card's full answer follows in brackets
const ansHtml = q => `Answer <b>${esc(q.a)}</b>${q.full ? ` <span class="full">(${esc(q.full)})</span>` : ""}`;
// the answer line, then the host's explanation if they wrote one
const ansBlock = q => `<div class="ans">${ansHtml(q)}</div>${q.why ? `<div class="why"><span class="why-t">Explanation</span>${esc(q.why)}</div>` : ""}`;
const qCard = (q, k, body, cls = "") => `<li class="rev ${cls}">
  <div class="rev-n">${k + 1}</div>
  <div class="rev-body">${cat(q.c)}<div class="rev-q${q.q.length > 220 ? " long" : ""}${fmtCls(q.fmt)}">${qtext(q.q, q.fmt)}</div>${pics(q)}${body}</div></li>`;
// a label on each question only when they differ
const mixedCats = qs => new Set(qs.map(q => q.c)).size > 1;
const qCards = (qs, body, cls = () => "") => { const lab = mixedCats(qs); return `<ol class="review">${qs.map((q, k) => qCard(lab ? q : { ...q, c: "" }, k, body(q, k), cls(k))).join("")}</ol>`; };
// what a player typed in the boxes of a question with several answers, each one coloured right or wrong
const saidHtml = (g, parts, one, claimed = []) => !parts || !String(g).includes(" | ") ? `<b>${esc(saidText(g))}</b>`
  : String(g).split(" | ").map((x, j) => { const v = x.trim(), hit = v && !claimed.includes(j) && !claimed.includes(null) && parts.some(p => partHits(v, [p], one)[0]); return v ? `<b class="${hit ? "hit-t" : "miss-t"}">${esc(v)}<span class="sr"> (${hit ? "right" : "wrong"})</span></b>` : "<b>–</b>"; }).join(", ");
const markerOf = at => at.mode === "hosted" ? checkLoose : check;
// Right / Partly right / Wrong beside a player's answer, for the host and the Moderator
const rowTag = (a, k, extra = "") => a.ok[k] ? `<span class="hit-t">Right · ${a.pts ? a.pts[k] : MAX_PTS} pts${extra}</span>`
  : a.given[k] && a.pts && a.pts[k] > 0 ? `<span class="half-t">Partly right · ${a.pts[k]} pts${extra}</span>`
  : `<span class="miss-t">${a.given[k] ? "Wrong" : "No answer"}</span>`;
const claimTag = (a, k) => claimedBoxes(a, k).length ? ` <span class="muted">· player marked it wrong</span>` : "";
const backBtns = () => {
  document.querySelectorAll(".back").forEach(b => b.onclick = home);
};

// who decides an appeal: the host for a hosted quiz (attempt h-<quiz id>-<player>), the Moderator for everything else
const hostedIdOf = attempt => (/^h-([^-]+)-/.exec(attempt) || [])[1];
function judgeOf(attempt) {
  const hid = hostedIdOf(attempt);
  if (!hid) return MOD;
  const h = (hostedCache || []).find(x => x.id === hid);
  return h ? h.host : null;
}
const judgeName = attempt => { const j = judgeOf(attempt); return j === MOD ? "the moderator" : j || "the host"; };
const toJudge = (appeals, p) => appeals.filter(x => x.status === "open" && judgeOf(x.attempt) === p);
// Accept / Reject buttons; `after` redraws the page once the decision is saved
function wireRules(p, after) {
  $app.querySelectorAll("[data-rule]").forEach(b => b.onclick = async () => {
    const both = b.parentElement.querySelectorAll("[data-rule]");
    both.forEach(x => x.disabled = true);
    try { await store.rule(b.dataset.id, b.dataset.rule, p); }
    catch (e) {
      both.forEach(x => x.disabled = false);
      return alertBox(e.code === "permission-denied" && p !== MOD ? "Hosts can't decide appeals yet. Ask Sreehari to publish the new Firestore rules." : `Couldn't save that (${e.code || e.message}).`);
    }
    after();
  });
}

// open appeals for this player to decide, then the ones they sent themselves
function judgeList(appeals, p) {
  const open = toJudge(appeals, p).sort((x, y) => x.ts - y.ts);
  const mine = appeals.filter(x => x.player === p).sort((x, y) => y.ts - x.ts).slice(0, 10);
  const mineHtml = mine.length ? `<section class="appeals">
      <h2>Your appeals</h2>
      <ul>${mine.map(x => `<li class="judge"><div class="j-who">${esc(x.label || "")}</div>
        <div class="rev-q${fmtCls(x.fmt)}">${qtext(x.q, x.fmt)}</div>
        <div class="given"><span class="you">You said <b>${esc(x.given)}</b></span><span class="muted">Answer <b>${esc(x.a)}</b></span></div>
        <div class="appeal ap-${x.status}">${x.status === "open" ? `Waiting for ${esc(judgeName(x.attempt))}` : x.status === "accepted" ? `Accepted by ${esc(x.by)}` : `Rejected by ${esc(x.by)}`}</div></li>`).join("")}</ul>
    </section>` : "";
  if (!open.length) return mineHtml;
  return `<section class="appeals">
      <h2>Appeals to judge</h2>
      <ul>${open.map(x => `<li class="judge">
        <div class="j-who"><b>${esc(x.name || dn(x.player))}</b>${isGuest(x.player) ? ` <span class="muted">(guest)</span>` : ""} says their answer should count${x.label ? ` <span class="muted">· ${esc(x.label)}</span>` : ""}</div>
        <div class="rev-q${fmtCls(x.fmt)}">${qtext(x.q, x.fmt)}</div>
        <div class="given"><span class="miss-t">Said</span><span class="you"><b>${esc(x.given)}</b></span></div>
        <div class="ans">Answer <b>${esc(x.a)}</b></div>
        <div class="actions"><button class="btn ghost" data-rule="rejected" data-id="${esc(x.id)}">Reject</button><button class="btn" data-rule="accepted" data-id="${esc(x.id)}">Accept</button></div>
      </li>`).join("")}</ul>
      <p class="fine">Accepting gives the points the answer would have earned. You can change a decision later from ${p === MOD ? "the quiz's answers" : `"Everyone's answers" on your quiz`}.</p>
    </section>` + mineHtml;
}

async function review(at, qs, list, stay = false) {
  header();
  document.body.dataset.page = "review";
  if (!at) return home();
  const y = window.scrollY;
  if (!stay) loading();
  let appeals = [];
  [qs, appeals] = await Promise.all([qs || quizQuestions(at), store.appeals().catch(() => [])]);
  const claims = claimsFrom(appeals);
  // a claim just made here counts even if this read missed it
  if (stay) for (const c of stay) if (!claims.some(x => x.id === c.id)) claims.push(c);
  appeals = grantsFor(appeals);
  at = withAppeals(at, appeals, claims);
  const mineAp = k => appeals.find(x => x.attempt === at.id && x.k === k);
  const canAppeal = at.done && !at.practice && at.player === me() && at.pts;
  // "My answer is wrong": one button, or one per right answer when the question had several boxes
  const rightBoxes = (k, g) => {
    const parts = partsFor(at, qs[k]), said = String(g).split(" | ").map(x => x.trim());
    if (!parts || said.length < 2 || (at.base || at).pts[k] === 0) return null;
    const right = said.map((v, j) => v && partHits(v, parts, markerOf(at)).some(Boolean) ? j : -1).filter(j => j >= 0);
    return right.length > 1 && right.length === partHits(g, parts, markerOf(at)).filter(Boolean).length ? right.map(j => ({ j, v: said[j], of: right.length })) : null;
  };
  const claimLine = (k, g) => {
    const gone = claimedBoxes(at, k), lost = gone.length ? Math.round((at.base.pts[k] - at.pts[k]) * 10) / 10 : 0;
    const done = gone.length ? `<div class="appeal ap-rejected">${at.player === me() ? "You" : esc(dn(at.player))} marked this ${at.pts[k] > 0 ? "partly " : ""}wrong · ${lost} pts taken off</div>` : "";
    // each claim is made once: after an appeal has put its points back, that decision stands
    const settled = !gone.length && claims.some(c => c.attempt === at.id && c.k === k);
    if (!canAppeal || !g || !(at.pts[k] > 0) || settled) return done;
    const boxes = rightBoxes(k, g);
    return done + `<div class="appeal claim">${boxes ? boxes.filter(b => !gone.includes(b.j)).map(b => `<button class="btn ghost small" data-claim="${k}" data-box="${b.j}" data-of="${b.of}">"${esc(b.v)}" is wrong</button>`).join(" ")
      : `<button class="btn ghost small" data-claim="${k}">My answer is wrong</button>`}</div>`;
  };
  const apLine = (k, g) => claimLine(k, g) + rulingLine(k, g);
  const rulingLine = (k, g) => {
    // an accepted appeal the player has since marked wrong no longer stands
    const x = claimedBoxes(at, k).length && (mineAp(k) || {}).status === "accepted" ? { hide: true } : mineAp(k);
    if (x && x.hide) return "";
    if (x && x.grant) return x.as ? "" : `<div class="appeal ap-accepted">Marked right by Sreehari</div>`;
    if (x && x.mod && x.status === "accepted") return `<div class="appeal ap-accepted">Marked right by the moderator</div>`;
    if (x && x.mod && x.status === "rejected") return `<div class="appeal ap-rejected">Marked wrong by the moderator</div>`;
    if (!canAppeal || !g) return "";
    if (!x) return at.ok[k] ? "" : `<div class="appeal"><button class="btn ghost small" data-appeal="${k}">Appeal: my answer is right</button></div>`;
    return `<div class="appeal ap-${x.status}">${x.status === "open" ? `Appeal sent, waiting for ${esc(judgeName(at.id))}` : x.status === "accepted" ? `Appeal accepted by ${esc(x.by)}` : `Appeal rejected by ${esc(x.by)}`}</div>`;
  };
  document.body.dataset.topic = atKey(at);
  $app.innerHTML = `
    ${poster(atKey(at), `<div class="kicker">${at.practice ? "Practice · " : ""}${atLabel(at)} · ${esc(dn(at.player))}</div>
      <div class="score"><span class="score-n big">${total(at)}</span><span class="score-of">/ ${outOf(at)} points · ${at.ok.filter(Boolean).length} of ${at.n} right${at.spent ? ` · <span class="nb">finished in ${took(at.spent)}</span>` : ""}</span></div>
      ${marks(at)}
      ${at.practice ? `<p class="fine">Just for practice. This score isn't on any leaderboard, and only this device keeps it.</p>` : othersLine(list, at)}
      <div class="actions"><button class="btn ghost back" id="back">${guestHid ? "Back to the quiz" : "Back to the deck"}</button>${at.practice ? `<button class="btn" id="again">Play again</button>` : at.done && at.player === me() && at.mode !== "hosted" ? `<button class="btn" id="share">Share on WhatsApp</button>` : ""}</div>`, { art: at.mode !== "hosted", cls: "compact" })}
    ${qCards(qs, (q, k) => {
      const g = at.given[k];
      const parts = partsFor(at, q), hits = parts && g ? partHits(g, parts, markerOf(at)) : null, gone = claimedBoxes(at, k);
      const nh = !hits || gone.includes(null) ? 0 : Math.max(0, hits.filter(Boolean).length - gone.length);
      const verdict = hits && nh && !at.ok[k]
        ? `<span class="half-t">${nh} of ${parts.length} parts right · ${at.pts[k]} pts${at.secs && at.secs[k] != null ? ` · ${took(at.secs[k])}` : ""}</span>`
        : at.ok[k]
        ? `<span class="hit-t">Correct${at.pts ? ` · ${at.pts[k]} pts` : ""}${at.secs && at.secs[k] != null ? ` · ${took(at.secs[k])}` : ""}</span>`
        : `<span class="miss-t">${g ? "Wrong" : "No answer"}${at.secs && at.secs[k] != null && g ? ` · ${took(at.secs[k])}` : ""}</span>`;
      return `<div class="given">${verdict}<span class="you">${g ? `You said ${saidHtml(g, parts, markerOf(at), gone)}` : ""}</span></div>
        ${ansBlock(q)}${apLine(k, g)}`;
    }, k => at.ok[k] ? "ok" : "no")}
    <div class="actions center"><button class="btn back" id="back2">${guestHid ? "Back to the quiz" : "Back to the deck"}</button></div>`;
  backBtns();
  const shb = document.getElementById("share");
  if (shb) shb.onclick = () => shareResult(at);
  const ag = document.getElementById("again");
  if (ag) ag.onclick = () => startPractice(at, true);
  $app.querySelectorAll("[data-claim]").forEach(b => b.onclick = () => {
    const line = b.parentElement, was = [...line.children], k = +b.dataset.claim, q = qs[k];
    const box = b.dataset.box == null ? null : +b.dataset.box, of = +b.dataset.of || 1;
    const off = Math.round((at.base || at).pts[k] / of * 10) / 10;
    line.innerHTML = `<p class="claim-q">Mark it wrong? ${off} points come off straight away.</p><button class="btn small" data-yes>Yes, mark it wrong</button> <button class="btn ghost small" data-no>Cancel</button>`;
    line.querySelector("[data-no]").onclick = () => { line.replaceChildren(...was); b.focus(); };
    const yes = line.querySelector("[data-yes]");
    yes.focus();
    yes.onclick = async () => {
      yes.disabled = true;
      let c;
      try {
        c = await store.claim({ attempt: at.id, k, box, of, player: at.player, ...(isGuest(at.player) ? { name: dn(at.player) } : {}), given: at.given[k], q: q.q, a: q.a, label: atLabel(at) });
      } catch (e) {
        yes.disabled = false;
        line.querySelector(".claim-q").textContent = `Couldn't save that (${e.code || e.message}). Try again.`;
        return;
      }
      review(at, qs, list, [...(stay || []), c]);
    };
  });
  if (stay) window.scrollTo(0, y);
  $app.querySelectorAll("[data-appeal]").forEach(b => b.onclick = async () => {
    const k = +b.dataset.appeal, q = qs[k];
    b.disabled = true;
    try {
      await store.appeal({ attempt: at.id, k, player: at.player, ...(isGuest(at.player) ? { name: dn(at.player) } : {}), given: at.given[k], q: q.q, ...(q.fmt ? { fmt: q.fmt } : {}), a: q.a, label: atLabel(at) });
      b.parentElement.className = "appeal ap-open"; b.parentElement.textContent = `Appeal sent, waiting for ${judgeName(at.id)}`;
    } catch (e) {
      b.disabled = false;
      alertBox(e.code === "permission-denied" ? "Appeals aren't switched on yet. Ask Sreehari to publish the new Firestore rules." : `Couldn't send the appeal (${e.code || e.message}).`);
    }
  });
}

// ---------- practice: a closed quiz a crew member missed, played for fun ----------
// No clock, no points that count. A practice attempt looks like a real one (practice: true) but is kept only in this
// browser and never goes to Firestore, so no table, streak, crown, log or email can pick it up.
const practiceId = q => `x-${q.mode === "hosted" ? q.hid : q.mode === "special" ? q.week : "d" + q.day}-${me()}`;
const practiceStore = {
  key: id => `magellan:practice:${id}`,
  async attempt(id) { try { return JSON.parse(localStorage.getItem(this.key(id))); } catch (e) { return null; } },
  async update(id, patch) { localStorage.setItem(this.key(id), JSON.stringify({ ...await this.attempt(id), ...patch })); },
};
const storeFor = at => at.practice ? practiceStore : store;
// the six players only, and never the one who set the quiz
const canPractise = host => !guestHid && PLAYERS.includes(me()) && me() !== host;
const practised = q => { try { return JSON.parse(localStorage.getItem(practiceStore.key(practiceId(q)))); } catch (e) { return null; } };
const practiceScore = at => total(at.mode === "hosted" ? gradeHosted(at, hostedCache || []) : at);
async function startPractice(q, fresh = false) {
  const id = practiceId(q), old = practised(q);
  if (old && !fresh) return play(old);
  const { mode, n } = q, blank = v => Array(n).fill(v);
  const at = { id, practice: true, mode, n, ...(mode === "hosted" ? { hid: q.hid } : { day: q.day }), ...(mode === "special" ? { week: q.week } : {}), ...(mode === "daily" ? { set: q.set } : {}),
    player: me(), start: 0, given: blank(null), ok: blank(false), pts: blank(0), secs: blank(null), score: 0, cur: -1, done: false, ts: Date.now() };
  localStorage.removeItem(draftKey(id));
  localStorage.setItem(practiceStore.key(id), JSON.stringify(at));
  return play(at);
}
const practiceReview = async at => { if (at.mode === "hosted" && !hostedCache) await loadHosted(); return review(gradeHosted(at, hostedCache || [])); };
const practiceNote = q => { const a = practised(q); return a && a.done ? `<p class="lede">Your practice score: <b>${practiceScore(a)}</b> of ${outOf(a)}. It isn't on any leaderboard.</p>`
  : `<p class="lede">You can still play it for practice. There's no clock, and it won't change any leaderboard.</p>`; };
const practiceBtns = q => { const a = practised(q); return a && a.done ? `<button class="btn" id="pr-see">Review your practice</button><button class="btn ghost" id="pr-again">Play again</button>`
  : `<button class="btn" id="pr-go">${a ? "Continue practice" : "Play for practice"}</button>`; };
function wirePractice(q) {
  const on = (id, f) => { const b = document.getElementById(id); if (b) b.onclick = f; };
  on("pr-go", () => startPractice(q)); on("pr-again", () => startPractice(q, true)); on("pr-see", () => practiceReview(practised(q)));
}
// how a missed quiz reads in a list
const missedHtml = (q, host) => { const a = canPractise(host) && practised(q); return a && a.done ? `<span class="muted">Practice ${practiceScore(a)}</span>` : `<span class="muted">You didn't play</span>`; };
const missedGo = host => canPractise(host) ? "Play or review →" : "Review →";

// answers for a finished day that this player didn't play
async function reviewDay(d, list, sp, answers = false) {
  header();
  document.body.dataset.page = "review";
  if (sp ? spState(sp) !== "closed" && me() !== SETTER : d >= today()) return home();
  if (!answers && canPractise(sp ? SETTER : null)) {
    // ask before showing any answers, so a missed quiz can still be played for practice
    const quiz = sp ? { mode: "special", week: sp.week, day: d, n: sp.n } : { mode: "daily", day: d, set: setOf(d), n: PER_QUIZ };
    document.body.dataset.topic = sp ? "pv" : topicOf(d);
    $app.innerHTML = poster(sp ? "pv" : topicOf(d), `<div class="kicker">${sp ? `${SPECIAL} · ${dayDate(d)}` : dayLabel(d)}</div>
      <h1>You missed this one.</h1>
      ${practiceNote(quiz)}
      ${othersLine(list)}
      <div class="actions">${practiceBtns(quiz)}<button class="btn ghost" id="answers">See the answers</button><button class="btn ghost back" id="back">Back to the deck</button></div>`);
    backBtns(); wirePractice(quiz);
    document.getElementById("answers").onclick = () => reviewDay(d, list, sp, true);
    window.scrollTo(0, 0);
    return;
  }
  loading();
  const qs = sp ? await specialQuestions(sp.week) : await dayQuestions(d);
  document.body.dataset.topic = sp ? "pv" : topicOf(d);
  $app.innerHTML = `
    ${poster(sp ? "pv" : topicOf(d), `<div class="kicker">${sp ? `${SPECIAL} · ${dayDate(d)}` : dayLabel(d)}</div>
      <h1>The answers</h1>
      <p class="lede">${sp && me() === SETTER ? "Your questions, with the crew's scores so far." : "You didn't sail this one, but here's what was asked."}</p>
      ${othersLine(list)}
      <div class="actions"><button class="btn ghost back" id="back">Back to the deck</button></div>`, { cls: "compact" })}
    ${qCards(qs, ansBlock)}
    <div class="actions center"><button class="btn back" id="back2">Back to the deck</button></div>`;
  backBtns();
}

// ---------- streaks, weekly table, sharing ----------
const playedDays = (attempts, p) => new Set(attempts.filter(a => daily(a) && a.player === p && a.cur >= 0).map(a => a.day));
// days in a row with a daily set played; today not played yet doesn't break it until the day is over
function streak(attempts, p, d = today()) {
  const s = playedDays(attempts, p);
  let k = s.has(d) ? d : d - 1, n = 0;
  while (k >= 0 && s.has(k)) { n++; k--; }
  return n;
}
function bestStreak(attempts, p) {
  let best = 0, run = 0, prev = -2;
  for (const x of [...playedDays(attempts, p)].sort((a, b) => a - b)) { run = x === prev + 1 ? run + 1 : 1; prev = x; best = Math.max(best, run); }
  return best;
}
// weeks run Sunday to Saturday (each day starting 9:00 AM); week 0 is Sun 13 Dec to Sat 19 Dec 2026
const weekOf = d => Math.floor(d / 7);
const weekFirst = w => 7 * w, weekLast = w => 7 * w + 6;
function shareText(at, attempts) {
  const sq = at.ok.map((o, k) => o ? (at.pts && at.pts[k] < MAX_PTS ? "🟨" : "🟩") : at.given[k] ? "🟥" : "⬜");
  const lines = [];
  for (let i = 0; i < sq.length; i += 10) lines.push(sq.slice(i, i + 10).join(""));
  return `🧭 Magellan · ${special(at) ? SPECIAL : `Day ${at.day + 1}`} · ${dayDate(at.day)}\n`
    + `${at.player}: ${total(at)}/${outOf(at)}\n${lines.join("\n")}\n${location.origin}${location.pathname}`;
}
async function shareResult(at) {
  let attempts = [];
  try { attempts = await store.attempts(); } catch (e) {}
  const text = shareText(at, attempts);
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
}
// "install as an app": Android Chrome offers a prompt we can trigger; iPhone needs Share > Add to Home Screen
let installEvt = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; const b = document.getElementById("install"); if (b) b.hidden = false; });
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
function installBox() {
  if (standalone()) return "";
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return `<section class="install">
      <h2>Get the app</h2>
      <p class="fine">${ios ? "On iPhone: tap the Share button in Safari, then <b>Add to Home Screen</b>." : "Put Magellan on your home screen and it opens full-screen like an app."}</p>
      ${ios ? "" : `<div class="actions"><button class="btn ghost" id="install" ${installEvt ? "" : "hidden"}>Install Magellan</button></div>
      <p class="fine muted" id="install-hint" ${installEvt ? "hidden" : ""}>In Chrome: tap the ⋮ menu, then <b>Add to Home screen</b> or <b>Install app</b>.</p>`}
    </section>`;
}
function wireInstall() {
  const b = document.getElementById("install");
  if (b) b.onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; home(); };
}

// ---------- reminders: a notification two hours before a quiz closes ----------
// The browser gives each device an address for notifications; it is saved with the player's name in push/{id}, and
// tools/reminders/Code.gs (Google Apps Script, every 5 minutes) sends to whoever hasn't played. This device remembers
// who turned them on, so signing in as someone else for a moment doesn't move their reminders.
const REMIND = "magellan:remind";   // { p: player, id }
const reminding = () => { try { return JSON.parse(localStorage.getItem(REMIND)); } catch (e) { return null; } };
const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
async function subscribePush(p, key) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // a subscription made with an older key can't be used any more
  if (sub && b64url(sub.options.applicationServerKey) !== key) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64url(key) });
  const id = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sub.endpoint)));
  const was = reminding();
  if (!was || was.p !== p || was.id !== id) {
    await store.savePush(id, { player: p, endpoint: sub.endpoint, p256dh: b64url(sub.getKey("p256dh")), auth: b64url(sub.getKey("auth")), ts: Date.now() });
    localStorage.setItem(REMIND, JSON.stringify({ p, id }));
  }
  return reg;
}
async function remindBox(p, msg = "") {
  const key = await store.pushKey().catch(() => null), $b = document.getElementById("remind");
  if (!$b || !key) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /macintosh/i.test(navigator.userAgent));
  const was = reminding();
  let on = !!was && was.p === p && canPush() && Notification.permission === "granted";
  // the browser may have changed this device's address since last time
  if (on) await subscribePush(p, key).catch(() => { on = false; });
  let body;
  if (on) body = `<p class="fine">On for ${esc(p)} on this device. You get a notification two hours before a quiz closes, if you haven't played it.</p>
      <div class="actions"><button class="btn ghost" id="remind-off">Turn off</button></div>`;
  else if (!canPush()) body = `<p class="fine">${ios && !standalone() ? "To get a notification two hours before a quiz closes, first add Magellan to your Home Screen: tap Share in Safari, then <b>Add to Home Screen</b>. Open it from there and turn reminders on."
      : "This browser can't show notifications. Open Magellan in Chrome to get one two hours before a quiz closes."}</p>`;
  else if (Notification.permission === "denied") body = `<p class="fine">Notifications from Magellan are blocked on this device. Allow them in your ${ios ? "phone's" : "browser's"} settings for this site, then open this page again.</p>`;
  else body = `<p class="fine">Get a notification on this device two hours before a quiz closes, if you haven't played it. Turn it on once on your phone and once on your computer.${was && was.p !== p && canPush() ? ` This device reminds ${esc(was.p)} now.` : ""}</p>
      <div class="actions"><button class="btn" id="remind-on">Turn on reminders</button></div>`;
  $b.innerHTML = `<h2>Quiz reminders</h2>${body}${msg ? `<p class="err" role="alert">${esc(msg)}</p>` : ""}`;
  $b.hidden = false;
  const bon = document.getElementById("remind-on"), off = document.getElementById("remind-off");
  if (bon) bon.onclick = async () => {
    bon.disabled = true;
    try {
      const ans = await Notification.requestPermission();   // iPhones only ask straight from a tap
      if (ans !== "granted") return remindBox(p, ans === "denied" ? "" : "Reminders need your permission. Tap the button again and choose Allow.");
      const reg = await subscribePush(p, key);
      reg.showNotification("Reminders are on", { body: `${p}, you'll hear from Magellan two hours before a quiz closes.`, icon: "icons/icon-192.png", badge: "icons/badge.png", tag: "on" }).catch(() => {});
      remindBox(p);
    } catch (e) { remindBox(p, `Couldn't turn reminders on (${e.code || e.message}). Check your connection and try again.`); }
  };
  if (off) off.onclick = async () => {
    off.disabled = true;
    try {
      await store.dropPush(reminding().id);
      localStorage.removeItem(REMIND);
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
      remindBox(p);
    } catch (e) { remindBox(p, `Couldn't turn reminders off (${e.code || e.message}). Check your connection and try again.`); }
  };
}

// ---------- personal stats ----------
async function statsPage(p) {
  header();
  loading();
  const { all, weeks } = await loadAll();
  const d = today();
  const mine = all.filter(a => daily(a) && a.player === p && a.cur >= 0 && (a.done || a.day < d)).sort((x, y) => x.day - y.day);
  const qsBy = new Map(await Promise.all(mine.map(async a => [a.day, await dayQuestions(a.day)])));
  let right = 0, answered = 0, secsSum = 0, timed = 0, fast = null;
  const cats = { history: [0, 0], geography: [0, 0] };
  for (const a of mine) {
    const qs = qsBy.get(a.day);
    for (let k = 0; k < a.n; k++) {
      if (k > a.cur && !a.done) continue;
      answered++;
      const c = cats[qs[k] && qs[k].c] || null;
      if (c) c[1]++;
      if (a.ok[k]) {
        right++; if (c) c[0]++;
        const s = a.secs && a.secs[k];
        if (s != null) { secsSum += s; timed++; if (!fast || s < fast.s) fast = { s, q: qs[k] }; }
      }
    }
  }
  const pts = mine.reduce((s, a) => s + total(a), 0);
  const best = mine.reduce((b, a) => !b || total(a) > total(b) ? a : b, null);
  const dRow = stats(all.filter(a => daily(a) && (a.done || a.day < d))).find(r => r.p === p) || { u: 0 };
  const pct = (x, y) => y ? Math.round(100 * x / y) + "%" : "–";
  // head to head: days you both finished, who scored more
  const h2h = PLAYERS.filter(o => o !== p).map(o => {
    let w = 0, l = 0, t = 0;
    for (const a of mine) {
      const b = all.find(x => daily(x) && x.player === o && x.day === a.day && x.cur >= 0 && (x.done || x.day < d));
      if (!b) continue;
      total(a) > total(b) ? w++ : total(a) < total(b) ? l++ : t++;
    }
    return { o, w, l, t };
  }).filter(r => r.w + r.l + r.t);
  const sp = all.filter(a => special(a) && a.player === p && a.done);
  const tile = (n, label) => `<div class="tile"><b>${n}</b><span>${label}</span></div>`;
  $app.innerHTML = `
    <section class="hero who-hero">
      ${mono(p, "lg")}
      <h1>${esc(p)}</h1>
      <div class="actions"><button class="btn ghost back" id="back">Back to the deck</button></div>
    </section>
    ${!mine.length ? `<p class="muted">No daily sets finished yet.</p>` : `<div class="statsgrid">
    <section class="st-wide">
      <h2>Daily sets</h2>
      <div class="tiles">
        ${tile(mine.length, "sets played")}
        ${tile(pts, "points")}
        ${tile(Math.round(pts / mine.length), "points per set")}
        ${tile(pct(right, answered), "answers right")}
        ${tile(timed ? (secsSum / timed).toFixed(1) + " s" : "–", "average time when right, in sets timed per question")}
        ${tile(`${dRow.u}D`, "distinctive answers")}
        ${tile(streak(all, p), "day streak now")}
        ${tile(bestStreak(all, p), "longest streak")}
      </div>
    </section>
    <section class="st-wide">
      <h2>Set by set</h2>
      <div class="runs"><ol>${mine.slice(-30).map(a => `<li class="t-topic-${topicOf(a.day)}" title="${esc(dayLabel(a.day))}: ${total(a)} of ${outOf(a)}"><b>${total(a)}</b><i style="height:${Math.max(1.5, 100 * total(a) / outOf(a))}%"></i><span>${dayDate(a.day).split(", ").pop()}</span></li>`).join("")}</ol></div>
      <p class="fine">Points out of 100 in ${mine.length > 30 ? "the last 30 sets" : "every set"}, in the colour of the day's topic.</p>
    </section>
    <section>
      <h2>Subjects</h2>
      <div class="tiles two">
        ${tile(pct(...cats.history), `history · ${cats.history[0]} of ${cats.history[1]}`)}
        ${tile(pct(...cats.geography), `geography · ${cats.geography[0]} of ${cats.geography[1]}`)}
      </div>
    </section>
    <section>
      <h2>Highlights</h2>
      <ul class="facts">
        ${best ? `<li><span>Best set</span><b>${total(best)} on Day ${best.day + 1} · ${dayDate(best.day)}</b></li>` : ""}
        ${fast ? `<li><span>Fastest right answer</span><b>${fast.s} s · ${esc(fast.q.a)}</b></li>` : ""}
        ${sp.length ? `<li><span>${SPECIAL}</span><b>${sp.length} played · ${sp.reduce((s, a) => s + total(a), 0)} points</b></li>` : ""}
      </ul>
    </section>
    ${h2h.length ? `<section>
      <h2>Head to head</h2>
      <table class="ledger h2h"><thead><tr><th>Against</th><th class="num">Won</th><th class="num">Lost</th><th class="num">Tied</th></tr></thead>
      <tbody>${h2h.map(r => `<tr><td class="pl">${mono(r.o)}<span class="pl-n">${esc(r.o)}</span></td><td class="num">${r.w}</td><td class="num">${r.l}</td><td class="num">${r.t}</td></tr>`).join("")}</tbody></table>
      <p class="fine">Days you both finished the daily set, by points.</p>
    </section>` : ""}</div>`}`;
  document.body.dataset.page = "stats";
  backBtns();
}

// ---------- moderator ----------
async function loadAll() {
  let [all, weeks, appeals, nm] = await Promise.all([store.attempts(), loadSpecials(), store.appeals().catch(() => []), loadNames()]);
  all = await Promise.all(all.map(closeLate));
  const hosted = await loadHosted(all);
  const claims = claimsFrom(appeals);
  appeals = grantsFor(appeals);
  for (const a of all) if (a.name && isGuest(a.player)) NAMES[a.player] = a.name;
  return { all: all.map(a => withAppeals(applyParts(applyFlat(gradeHosted(a, hosted, nm))), appeals, claims)), raw: all, weeks, appeals, hosted };
}
// ---------- hosted quizzes: anyone in the crew sets one for the others ----------
// Questions live in Firestore hosted/{id}; the answers sit in hostedKeys/{id}, which the rules only let
// the host, and each player once they've finished it, read before it closes. So answers are saved unmarked
// while playing and marked the moment that player finishes; the full results table is final once it closes.
let hostedCache = null;
const hostedState = h => Date.now() < h.open ? "soon" : Date.now() <= h.close ? "open" : "closed";
const hostedOf = hid => (hostedCache || []).find(x => x.id === hid) || { title: "Hosted quiz", host: "" };
const hostedTitle = hid => { const h = (hostedCache || []).find(x => x.id === hid); return h ? `${h.title} · by ${h.host}` : "Hosted quiz"; };
// fixes to hosted questions after they were published (a hosted quiz can't be edited in Firestore)
const HOSTED_FIX = {
  // "Words of 2026" Q9: the question gave the answer away ("commonly expressed as P(doom)")
  FUc6ryBjEC9cwfahDclw: { 8: "Which term refers to the estimated probability of artificial intelligence causing the collapse of human civilisation and featured on Collins Dictionary's 2026 Word of the Year shortlist?" },
};
// hosted answers the checker let through that the host has marked wrong (the player can still appeal)
const HOSTED_WRONG = [
  { attempt: "h-AiVI3xam12MpBvREWU0k-Ameen", k: 5 },   // 28 Dec, "Persephone Tower"
];
async function loadHosted(attempts = []) {
  const list = await store.hostedList().catch(() => []), p = me();
  for (const h of list) for (const [k, q] of Object.entries(HOSTED_FIX[h.id] || {})) if (h.qs[k]) h.qs[k] = { ...h.qs[k], q, fmt: null };
  const finished = h => attempts.some(a => a.mode === "hosted" && a.hid === h.id && a.player === p && a.done);
  await Promise.all(list.map(async h => { h.keys = hostedState(h) === "closed" || h.host === p || finished(h) ? await store.hostedKeys(h.id) : null; }));
  return (hostedCache = list.sort((x, y) => y.open - x.open));
}
// hosted answers are marked more kindly than the daily bank: no look-alike-name rule and more room for typos
function checkLoose(given, item) {
  if (check(given, item, null)) return true;
  if (item.k === "year") return false;
  const g = norm(given), gs = g.replace(/ /g, "");
  if (!g || /^\d+$/.test(g)) return false;
  for (const a of item.alts.map(norm).filter(Boolean)) {
    const as = a.replace(/ /g, "");
    if (/^\d+$/.test(as)) continue;
    const max = as.length <= 3 ? 0 : as.length <= 5 ? 1 : as.length <= 8 ? 2 : Math.ceil(as.length * 0.3);
    if (lev(gs, as, max) <= max) return true;
    // typed more or less than the key: "the eiffel tower paris" for "eiffel tower", "gauguin" for "paul gauguin"
    const [short, long] = gs.length < as.length ? [gs, as] : [as, gs];
    if (short.length >= 5 && short.length >= long.length * 0.6 && long.includes(short)) return true;
    // a person's surname on its own, misspelt or not: "van gough" for "vincent van gogh"
    const last = a.split(" ").pop();
    if (a.includes(" ") && last.length >= 4 && g.split(" ").some(t => lev(t, last, last.length <= 5 ? 1 : 2) <= (last.length <= 5 ? 1 : 2))) return true;
  }
  return false;
}
// a question with several answers: the public question says how many (parts: 2), its key lists the spellings of each one as
// JSON text ('[["Paris"],["France"]]', since Firestore can't hold a list of lists). Each is worth an equal share of the points.
const keyParts = x => { try { return x.parts ? JSON.parse(x.parts) : null; } catch (e) { return null; } };
const keyItem = (h, k) => { const x = h.keys.keys[k]; return { a: x.a, alts: x.alts, k: x.kind || "entity", parts: keyParts(x) }; };
function gradeHosted(a, hosted, nm) {
  if (a.mode !== "hosted") return a;
  const h = hosted.find(x => x.id === a.hid);
  if (!h || !h.keys) return { ...a, pending: true };
  const items = a.given.map((_, k) => keyItem(h, k));
  const hits = a.given.map((g, k) => g && items[k].parts ? partHits(g, items[k].parts, checkLoose) : null);
  const ok = a.given.map((g, k) => hits[k] ? hits[k].every(Boolean) : !!g && checkLoose(g, items[k]));
  for (const x of HOSTED_WRONG) if (x.attempt === a.id) { ok[x.k] = false; hits[x.k] = null; }
  const secs = k => a.secs && a.secs[k] != null ? a.secs[k] : SECONDS;
  const pts = ok.map((o, k) => hits[k] ? partPts(a, secs(k), hits[k]) : o ? worthOf(a, secs(k)) : 0);
  return { ...a, ok, pts, score: Math.round(pts.reduce((x, y) => x + y, 0) * 10) / 10 };
}
async function hostedQuestions(hid) {
  const h = (hostedCache && hostedCache.find(x => x.id === hid)) || (await loadHosted()).find(x => x.id === hid);
  const shown = !!h.keys;
  return h.qs.map((q, k) => ({ id: `h:${hid}:${k}`, q: q.q, fmt: q.fmt || null, img: q.img ? [q.img] : [], c: `Hosted by ${h.host}`,
    a: shown ? h.keys.keys[k].a : "", alts: shown ? h.keys.keys[k].alts : [], why: shown ? h.keys.keys[k].why || "" : "", k: "entity", full: null,
    boxes: q.parts || 1, parts: shown ? keyParts(h.keys.keys[k]) : null }));
}
// shrink a picture in the browser so a whole quiz fits in one Firestore document (about 40 KB each)
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const sc = Math.min(1, 560 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  let u = c.toDataURL("image/webp", 0.6);
  if (!u.startsWith("data:image/webp")) u = c.toDataURL("image/jpeg", 0.65);
  return u;
}
const fmtAt = ms => new Date(ms).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const localInput = ms => { const d = new Date(ms - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
const ruleList = (time, share) => `<ul class="rules"><li><b>${time}</b> for the whole quiz on one page, in any order</li><li><b>10 pts</b> for every right answer${share}</li><li><b>Spelling</b> forgiven, surnames accepted</li></ul>`;
function hostedBox(all, hosted, p) {
  const recent = hosted.filter(h => hostedState(h) !== "closed" || Date.now() - h.close < 21 * DAY_MS);
  const row = h => {
    const st = hostedState(h), mine = all.find(a => a.mode === "hosted" && a.hid === h.id && a.player === p);
    const players = all.filter(a => a.mode === "hosted" && a.hid === h.id && a.done).length;
    let act;
    if (h.host === p) act = `${st === "soon" ? `<button class="btn ghost small" data-hdel="${h.id}">Delete</button> ` : `<button class="btn small" data-hans="${h.id}">Everyone's answers (${players})</button> `}<button class="btn ghost small" data-hres="${h.id}">${st === "closed" ? "Results" : "Results · guest link"}</button>`;
    else if (st === "soon") act = `<span class="muted">Opens ${fmtAt(h.open)}</span>`;
    else if (st === "open") act = mine && mine.done ? `<button class="btn ghost small" data-hres="${h.id}">You ${total(mine)} · Review</button>` : `<button class="btn small" data-hplay="${h.id}">${mine ? "Continue" : "Play"}</button>`;
    else act = `<button class="btn ghost small" data-hres="${h.id}">${mine && mine.cur >= 0 ? `You ${total(mine)} · Results` : !canPractise(h.host) ? "Results" : (practised({ mode: "hosted", hid: h.id }) || {}).done ? `Practice ${practiceScore(practised({ mode: "hosted", hid: h.id }))} · Results` : "Practice or results"}</button>`;
    return `<li class="hq"><div><b>${esc(h.title)}</b><div class="fine">By ${esc(h.host)} · ${h.qs.length} questions · ${st === "soon" ? `opens ${fmtAt(h.open)}` : st === "open" ? `closes ${fmtAt(h.close)}` : `closed ${fmtAt(h.close)}`}</div></div><div>${act}</div></li>`;
  };
  return `<section>
      <h2>Hosted quizzes</h2>
      ${recent.length ? `<ul class="hlist">${recent.map(row).join("")}</ul>` : `<p class="muted">No hosted quizzes yet. Set one for the crew.</p>`}
      <div class="actions"><button class="btn ghost" id="host">Host a quiz</button></div>
    </section>`;
}
function wireHosted(all, hosted, p) {
  const hb = document.getElementById("host");
  if (hb) hb.onclick = () => hostForm();
  $app.querySelectorAll("[data-hplay]").forEach(b => b.onclick = async () => {
    const h = hosted.find(x => x.id === b.dataset.hplay);
    if (hostedState(h) !== "open") return home();
    b.disabled = true;
    try { play(await store.startHosted(p, h.id, h.qs.length)); }
    catch (e) { b.disabled = false; alertBox(e.code === "permission-denied" ? "Hosted quizzes aren't switched on yet. Ask Sreehari to publish the new Firestore rules." : `Couldn't start (${e.code || e.message}).`); }
  });
  $app.querySelectorAll("[data-hres]").forEach(b => b.onclick = () => hostedResults(b.dataset.hres));
  $app.querySelectorAll("[data-hans]").forEach(b => b.onclick = () => hostAnswers(b.dataset.hans));
  $app.querySelectorAll("[data-hdel]").forEach(b => b.onclick = async () => {
    if (!confirmBox("Delete this quiz? It hasn't opened yet, so nobody has played it.")) return;
    try { await store.deleteHosted(b.dataset.hdel); home(); } catch (e) { alertBox(`Couldn't delete it (${e.code || e.message}).`); }
  });
}
const confirmBox = t => window.confirm(t);
async function hostedResults(hid, justDone = false) {
  header();
  document.body.dataset.page = "hres"; loading();
  let all, hosted;
  try { ({ all, hosted } = await loadAll()); }
  catch (e) { $app.innerHTML = `<div class="notice">Can't reach the quiz (${esc(e.code || e.message)}). Check your connection.</div>`; return; }
  const h = hosted.find(x => x.id === hid), p = me();
  if (!h) { if (!guestHid) return home(); $app.innerHTML = `<section class="hero"><h1>Quiz not found</h1><p class="lede">This link may be wrong, or the host deleted the quiz.</p></section>`; return; }
  const st = hostedState(h), closed = st === "closed";
  const mineRaw = all.find(a => a.mode === "hosted" && a.hid === hid && a.player === p);
  // while it's open, only finished players are marked and shown
  const list = all.filter(a => a.mode === "hosted" && a.hid === hid && a.cur >= 0 && a.player !== h.host && !a.pending && (closed || a.done));
  const mine = list.find(a => a.player === p);
  const marked = !!h.keys && (closed || !!mine || p === h.host);
  if (justDone && mine) return review(mine, null, list);
  // the crew (minus the host) plus every guest who played
  const who = [...new Set([...(guestHid ? [] : PLAYERS), ...list.map(a => a.player)])].filter(x => x !== h.host);
  const rows = marked ? stats(list, who).filter(r => r.n) : [];
  const quiz = { mode: "hosted", hid, n: h.qs.length }, late = closed && !mine && canPractise(h.host) && !!h.keys;
  const canPlay = st === "open" && p !== h.host && !(mineRaw && mineRaw.done);
  $app.innerHTML = `
    <section class="hero">
      <div class="kicker">Hosted by ${esc(h.host)} · ${h.qs.length} questions · ${st === "soon" ? `opens ${fmtAt(h.open)}` : closed ? `closed ${fmtAt(h.close)}` : `closes ${fmtAt(h.close)}`}</div>
      <h1>${esc(h.title)}</h1>
      ${canPlay && !mineRaw ? `${ruleList(`${h.qs.length} min`, "")}<p class="fine">You submit once, at the end. The clock keeps running if you leave, and whatever you have typed is saved when it runs out.</p>` : ""}
      ${canPlay ? clockNote(mineRaw) : ""}
      ${late ? practiceNote(quiz) : ""}
      ${st === "soon" ? `<p class="lede">It opens ${fmtAt(h.open)}. Come back then.</p>` : ""}
      <div class="actions">${guestHid ? "" : `<button class="btn ghost back" id="back">Back to the deck</button>`}${canPlay ? `<button class="btn" id="hplay">${mineRaw && mineRaw.cur >= 0 ? "Continue" : "Start the quiz"}</button>` : ""}${late ? practiceBtns(quiz) : ""}${mine ? `<button class="btn" id="hmine">Review your answers</button>` : ""}${closed && (!mine || p === h.host) ? `<button class="btn ghost" id="hall">See questions and answers</button>` : ""}${p === h.host ? `<button class="btn" id="hans">Everyone's answers</button><button class="btn ghost" id="hlink">Copy link for guests</button>` : ""}</div>
      ${p === h.host ? `<p class="fine">Anyone with the link can play this quiz under their own name and PIN. They only see this quiz and its results. <span class="muted" id="hlinkt">${esc(quizLink(hid))}</span></p>` : ""}
    </section>
    ${st === "soon" ? "" : `<section>
      <h2>${closed ? "Results" : "Results so far"}</h2>
      ${marked ? (rows.length ? ledgerTable(rows, p, () => "", { one: true }) : `<p class="muted">Nobody has finished it yet.</p>`) : `<p class="muted">Finish the quiz to see your score and the right answers.</p>`}
      ${marked && !closed ? `<p class="fine">Only players who have finished are shown. Final when it closes, ${fmtAt(h.close)}.</p>` : ""}
    </section>`}`;
  backBtns();
  const hp = document.getElementById("hplay");
  if (hp) hp.onclick = async () => {
    if (hostedState(h) !== "open") return hostedResults(hid);
    hp.disabled = true;
    try { play(await store.startHosted(p, h.id, h.qs.length, isGuest(p) ? { name: dn(p) } : {})); }
    catch (e) { hp.disabled = false; alertBox(e.code === "permission-denied" ? "Guest play isn't switched on yet. Ask the host to have Sreehari publish the new Firestore rules." : `Couldn't start (${e.code || e.message}).`); }
  };
  if (late) wirePractice(quiz);
  const hl = document.getElementById("hlink");
  if (hl) hl.onclick = async () => {
    try { await navigator.clipboard.writeText(quizLink(hid)); hl.textContent = "Link copied"; }
    catch (e) { hl.textContent = "Copy the link below"; }
  };
  const hm = document.getElementById("hmine"); if (hm) hm.onclick = () => review(mine, null, list);
  const hans = document.getElementById("hans");
  if (hans) hans.onclick = () => hostAnswers(hid);
  const ha = document.getElementById("hall");
  if (ha) ha.onclick = async () => {
    const qs = await hostedQuestions(hid);
    $app.innerHTML = `<section class="hero"><div class="kicker">Hosted by ${esc(h.host)}</div><h1>${esc(h.title)}</h1>
      <div class="actions"><button class="btn ghost back">${guestHid ? "Back to the quiz" : "Back to the deck"}</button></div></section>
      ${qCards(qs, ansBlock)}`;
    backBtns();
  };
  if (!guestHid) $app.querySelectorAll("[data-stats]").forEach(b => b.onclick = () => statsPage(b.dataset.stats));
}
// the host sees every player's answer to each question (like the Moderator does for daily quizzes) and decides the appeals
async function hostAnswers(hid, keepScroll = false) {
  const y = window.scrollY;
  header();
  document.body.dataset.page = "mod";
  if (!keepScroll) loading();
  let data;
  try { data = await loadAll(); }
  catch (e) { $app.innerHTML = `<div class="notice">Can't reach the quiz (${esc(e.code || e.message)}). Check your connection.</div>`; return; }
  const { all, appeals, hosted } = data, h = hosted.find(x => x.id === hid);
  if (!h) return home();
  const qs = await hostedQuestions(hid);
  const list = all.filter(a => a.mode === "hosted" && a.hid === hid && a.cur >= 0 && a.player !== h.host).sort((x, y) => (y.done - x.done) || dn(x.player).localeCompare(dn(y.player)));
  const row = (a, k) => {
    const g = a.given[k], answered = a.done || k < a.cur;
    const x = answered && a.done ? appeals.find(x => x.attempt === a.id && x.k === k) : null;
    const btn = (rule, text, cls) => `<button class="${cls}" data-rule="${rule}" data-id="${esc(x.id)}">${text}</button>`;
    let tag = !answered ? `<span class="muted">${a.sheet ? "still playing" : "not answered yet"}</span>`
      : rowTag(a, k, a.secs && a.secs[k] != null ? ` · ${a.secs[k]} s` : "") + (a.done ? claimTag(a, k) : "");
    let acts = "";
    if (x && x.status === "open") {
      tag += ` <span class="ap-open">· appealed</span>`;
      acts = `${btn("rejected", "Reject", "btn ghost small")} ${btn("accepted", "Accept", "btn small")}`;
    } else if (x) {
      tag += ` <span class="muted">· appeal ${x.status} by ${esc(x.by)}</span>`;
      acts = x.status === "accepted" ? btn("rejected", "Reject instead", "link") : btn("accepted", "Accept instead", "link");
    }
    return `<li class="mod-row"><span class="mod-p">${esc(dn(a.player))}</span><span class="mod-g">${answered && g ? saidHtml(g, partsFor(a, qs[k]), markerOf(a), claimedBoxes(a, k)).replace(/^<b>(.*)<\/b>$/s, "$1") : "–"}</span><span class="mod-t">${tag}</span><span class="mod-b">${acts}</span></li>`;
  };
  $app.innerHTML = `
    <section class="hero">
      <div class="kicker">Hosted by ${esc(h.host)} · ${hostedState(h) === "closed" ? `closed ${fmtAt(h.close)}` : `closes ${fmtAt(h.close)}`}</div>
      <h1>Everyone's answers</h1>
      ${list.length ? `<p class="fine">${list.map(a => `${esc(dn(a.player))} <b>${a.done ? total(a) : "playing"}</b>`).join(" · ")}</p>` : `<p class="muted">Nobody has played this one yet.</p>`}
      <p class="fine">When a player appeals an answer, Accept and Reject appear beside it here and under Appeals on your home page. You decide, not the Moderator.</p>
      <div class="actions"><button class="btn ghost" id="hback">Back to the quiz</button></div>
    </section>
    ${qCards(qs, (q, k) => `${ansBlock(q)}${list.length ? `<ul class="mod-rows">${list.map(a => row(a, k)).join("")}</ul>` : ""}`)}
    <div class="actions center"><button class="btn" id="hback2">Back to the quiz</button></div>`;
  document.getElementById("hback").onclick = document.getElementById("hback2").onclick = () => hostedResults(h.id);
  wireRules(h.host, () => hostAnswers(hid, true));
  window.scrollTo(0, keepScroll ? y : 0);
}
// the sign-in page for a quiz link: any name (crew names use their own PIN) and a 4-digit PIN
function guestPick() {
  entry(`<section class="hero">
      <div class="kicker">Magellan · hosted quiz</div>
      <h1>Who's playing?</h1>
      <p class="lede">Type your name and a 4-digit PIN. First time here? The PIN you type now becomes yours, so remember it for coming back to see your results.</p>
    </section>
    <form id="gpf" class="pin-form guest-form" autocomplete="off">
      <input type="text" id="gname" class="hin" maxlength="24" placeholder="Your name" aria-label="Your name" autocapitalize="words">
      <input type="password" id="pin" class="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="····" aria-label="PIN">
      <p id="msg" class="err" role="alert"></p>
      <div class="actions"><button type="submit" class="btn" id="ok">Continue</button></div>
    </form>`);
  const $n = document.getElementById("gname"), $pin = document.getElementById("pin"), $msg = document.getElementById("msg"), $ok = document.getElementById("ok");
  $n.focus();
  $pin.oninput = () => { $pin.value = $pin.value.replace(/\D/g, "").slice(0, 4); };
  document.getElementById("gpf").onsubmit = async e => {
    e.preventDefault();
    const name = $n.value.trim().replace(/\s+/g, " ");
    const crew = PLAYERS.find(x => x.toLowerCase() === name.toLowerCase());
    const slug = name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20);
    if (!slug) { $msg.textContent = "Type your name (letters or numbers)."; return; }
    if (slug === "moderator") { $msg.textContent = "Pick another name."; return; }
    if (!/^\d{4}$/.test($pin.value)) { $msg.textContent = "The PIN must be exactly 4 digits."; return; }
    const id = crew || "g-" + slug;
    $ok.disabled = true; $msg.textContent = "";
    try {
      const r = await store.auth.signIn(id, $pin.value);
      if (r === "wrong") { $msg.textContent = `Someone already uses the name ${name} with a different PIN. Check your PIN, or add your surname.`; $pin.value = ""; $ok.disabled = false; return; }
      if (!crew) { NAMES[id] = name; localStorage.setItem(`magellan:name:${id}`, name); }
      choose(id);
    } catch (err) {
      $ok.disabled = false;
      $msg.textContent = err.code === "auth/too-many-requests" ? "Too many tries. Wait a few minutes and try again." : `Couldn't sign in (${err.code || err.message}).`;
    }
  };
}
// ---------- the question box on the host form: type, select, press B, I or U ----------
const WHY_MAX = 1500;
const RT = [["b", "bold", "Bold", "Ctrl+B"], ["i", "italic", "Italic", "Ctrl+I"], ["u", "underline", "Underline", "Ctrl+U"]];
const rtHtml = label => `<div class="rt">
    <div class="rt-bar" role="toolbar" aria-label="Text style">${RT.map(([m, cmd, name, key]) => `<button type="button" class="rt-b" data-cmd="${cmd}" aria-pressed="false" aria-label="${name}" title="${name} (${key})"><${m}>${m.toUpperCase()}</${m}></button>`).join("")}<span class="rt-hint">Select words to style them</span></div>
    <div class="rt-box" data-f="q" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${label}" data-ph="Question"></div>
  </div>`;
// the box's plain text and its styled parts, in the shape rich() reads
function rtRead(box) {
  const chars = [], tail = () => chars.length && chars[chars.length - 1].c !== "\n";
  const walk = (node, u) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        const cs = getComputedStyle(n.parentNode), m = (+cs.fontWeight >= 600 ? "b" : "") + (cs.fontStyle === "italic" ? "i" : "") + (u ? "u" : "");
        for (const c of n.data.replace(/\u00a0/g, " ").split("")) chars.push({ c, m });
      } else if (n.nodeName === "BR") chars.push({ c: "\n", m: "" });
      else if (n.nodeType === 1) {
        const block = /^(DIV|P|LI)$/.test(n.nodeName);
        if (block && tail()) chars.push({ c: "\n", m: "" });
        walk(n, u || getComputedStyle(n).textDecorationLine.includes("underline"));
        if (block && n.nextSibling && tail()) chars.push({ c: "\n", m: "" });
      }
    }
  };
  walk(box, false);
  while (chars.length && /\s/.test(chars[0].c)) chars.shift();
  while (chars.length && /\s/.test(chars[chars.length - 1].c)) chars.pop();
  const fmt = [];
  chars.forEach(({ m }, k) => {
    const last = fmt[fmt.length - 1];
    if (m && last && last.e === k && last.m === m) last.e = k + 1; else if (m) fmt.push({ s: k, e: k + 1, m });
  });
  return { q: chars.map(x => x.c).join(""), fmt };
}
const rtEmpty = box => box.classList.toggle("empty", !box.textContent && box.querySelectorAll("br, div").length < 2);
function rtWire(rt) {
  const box = rt.querySelector(".rt-box"), btns = [...rt.querySelectorAll("[data-cmd]")];
  const sync = () => btns.forEach(b => b.setAttribute("aria-pressed", document.activeElement === box && document.queryCommandState(b.dataset.cmd)));
  btns.forEach(b => {
    b.onmousedown = e => e.preventDefault(); // keep the selection in the box
    b.onclick = () => { if (document.activeElement !== box) box.focus(); document.execCommand("styleWithCSS", false, false); document.execCommand(b.dataset.cmd); sync(); };
  });
  box.addEventListener("beforeinput", e => {
    if (e.inputType === "insertParagraph") { e.preventDefault(); document.execCommand("insertLineBreak"); }
  });
  box.addEventListener("paste", e => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain").replace(/\r/g, "")); });
  box.addEventListener("drop", e => e.preventDefault());
  box.addEventListener("input", () => { rtEmpty(box); sync(); });
  for (const ev of ["keyup", "mouseup", "focus", "blur"]) box.addEventListener(ev, () => setTimeout(sync));
  rtEmpty(box);
}
function hostForm() {
  header();
  const p = me(), now = Date.now();
  const qrow = k => `<li class="hrow" data-k="${k}">
      <div class="kicker"><span>Question ${k + 1}</span><button type="button" class="link" data-del aria-label="Remove question ${k + 1}">Remove</button></div>
      <div class="hcol">${rtHtml(`Question ${k + 1}`)}
        <img class="hprev" hidden alt="Picture for this question">
        <div class="hpicb"><label class="btn ghost small"><span>Add a picture</span><input type="file" class="sr" accept="image/*" data-f="img"></label><button type="button" class="link hnopic" hidden>Remove picture</button></div>
        <div class="hslide" hidden></div></div>
      <div class="hcol"><p class="hneed" hidden></p><input class="hin" data-f="a" placeholder="Answer" aria-label="Answer ${k + 1}">
        <input class="hin" data-f="alts" placeholder="Also accept (optional, commas)" aria-label="Also accept for question ${k + 1}">
        <div class="hmore"></div><div><button type="button" class="link" data-more>Add another answer</button> <span class="fine hsplit" hidden></span></div>
        <textarea class="hin" data-f="why" rows="4" maxlength="${WHY_MAX}" placeholder="Explanation (optional). Players see it with the answer after they finish." aria-label="Explanation ${k + 1}"></textarea></div>
    </li>`;
  document.body.dataset.page = "host";
  $app.innerHTML = `
    <section class="hero">
      <div class="kicker">Host a quiz</div>
      <h1>Set a quiz for the crew</h1>
      ${ruleList("1 min", ", split when you ask for several").replace("for the whole quiz on one page, in any order", "per question, on one clock for the whole quiz")}
      <p class="fine">You don't play your own quiz. Players see the right answers as soon as they finish.</p>
    </section>
    <section class="hup" id="hup">
      <div class="hup-t">
        <h2>Start from a file</h2>
        <p>Upload your quiz as Word, PDF or PowerPoint. The questions, pictures and answers fill in below for you to check before you publish.</p>
      </div>
      <div class="hup-a"><button type="button" class="btn" id="hfile">Choose a file</button><span class="fine hup-drop">or drop it here</span>
        <input type="file" id="hfi" accept=".docx,.pptx,.pdf,.docm,.pptm,.ppsx,.doc,.ppt" hidden></div>
      <div class="hup-s" id="hups" role="status" hidden></div>
      <details class="hup-h"><summary>What the file should look like</summary>
        <ul>
          <li>Word or PDF: number the questions and write "Answer:" under each one. A list of answers at the end, or a table with Question and Answer columns, works too.</li>
          <li>PowerPoint: one question on a slide, with its answer on the next slide or lower on the same slide.</li>
          <li>Put a picture with its question. Anything after "Explanation:" becomes the explanation.</li>
          <li>The file is read on your device. Only the quiz you publish is saved.</li>
        </ul></details>
    </section>
    <form id="hf" class="hform" autocomplete="off">
      <input class="hin" id="ht" placeholder="Title, e.g. Cricket World Cups" maxlength="60" required>
      <div class="hwhen"><label class="fine">Opens <input class="hin" type="datetime-local" id="ho" value="${localInput(now)}"></label>
        <label class="fine">Closes <input class="hin" type="datetime-local" id="hc" value="${localInput(now + DAY_MS)}"></label></div>
      <ol class="hqs" id="hqs">${[0, 1, 2, 3, 4].map(qrow).join("")}</ol>
      <div class="actions"><button type="button" class="btn ghost" id="hadd">Add a question</button></div>
      <p class="err" id="herr"></p>
      <div class="actions"><button type="button" class="btn ghost back">Cancel</button><button type="submit" class="btn" id="hsave">Publish quiz</button></div>
    </form>`;
  backBtns();
  const imgs = new Map();
  // a question can ask for several things: each extra answer gets its own box when playing and an equal share of the points
  const MAX_PARTS = 6;
  const addAnswer = (li, a = "", alts = []) => {
    const more = li.querySelector(".hmore");
    if (more.children.length >= MAX_PARTS - 1) return;
    more.insertAdjacentHTML("beforeend", `<div class="hans"><input class="hin" data-f="a"><button type="button" class="link">Remove</button><input class="hin" data-f="alts" placeholder="Also accept (optional, commas)"></div>`);
    const d = more.lastElementChild, [x, y] = d.querySelectorAll("input");
    x.value = a; y.value = alts.join(", ");
    d.querySelector("button").onclick = () => { d.remove(); answers(li); };
    answers(li);
    return x;
  };
  const answers = li => {
    const as = [...li.querySelectorAll('[data-f="a"]')], k = +li.dataset.k + 1, note = li.querySelector(".hsplit");
    as.forEach((x, j) => { x.placeholder = as.length > 1 ? `Answer ${j + 1}` : "Answer"; x.setAttribute("aria-label", as.length > 1 ? `Question ${k}, answer ${j + 1}` : `Answer ${k}`); });
    li.querySelector("[data-more]").hidden = as.length >= MAX_PARTS;
    note.hidden = as.length < 2;
    note.textContent = `${as.length} boxes, ${Math.round(MAX_PTS / as.length * 10) / 10} points each`;
  };
  const wire = li => {
    li.querySelector("[data-more]").onclick = () => addAnswer(li).focus();
    rtWire(li.querySelector(".rt"));
    const f = li.querySelector('[data-f="img"]');
    f.onchange = async () => {
      if (!f.files[0]) return;
      try { setPic(li, await shrink(f.files[0])); }
      catch (e) { need(li, "Couldn't read that picture. Try another one.", "q"); }
      f.value = "";
    };
    li.querySelector(".hnopic").onclick = () => setPic(li, "");
    li.querySelector("[data-del]").onclick = () => { imgs.delete(li); li.remove(); renumber(); };
    li.addEventListener("input", e => { if (e.target.matches(li.classList.contains("needs-q") ? '[data-f="q"]' : '[data-f="a"]')) need(li, ""); });
  };
  const setPic = (li, u) => {
    const pv = li.querySelector(".hprev");
    if (u) { imgs.set(li, u); pv.src = u; } else { imgs.delete(li); pv.removeAttribute("src"); }
    pv.hidden = li.querySelector(".hnopic").hidden = !u;
    li.querySelector(".hpicb span").textContent = u ? "Change picture" : "Add a picture";
  };
  // what an uploaded file left for the host to fix in this question
  // (at "q" when it is the question side that needs work)
  const need = (li, text, at = "a") => { const n = li.querySelector(".hneed"); n.textContent = text; n.hidden = !text; li.classList.toggle("needs", !!text); li.classList.toggle("needs-q", !!text && at === "q"); };
  const goFix = (li, x) => { li.scrollIntoView({ behavior: "smooth", block: "start" }); x.focus({ preventScroll: true }); };
  const renumber = () => [...document.getElementById("hqs").children].forEach((li, k) => {
    li.dataset.k = k; li.querySelector(".kicker span").textContent = `Question ${k + 1}`;
    li.querySelectorAll("[aria-label]").forEach(x => x.setAttribute("aria-label", x.getAttribute("aria-label").replace(/(question|answer|explanation) \d+/i, `$1 ${k + 1}`)));
    answers(li);
  });
  // put a ready-made question into a row (img is a data URL; parts, for several answers, is [{ a, alts }, ...] in place of a and alts)
  const fillRow = (li, { q = "", fmt = null, a = "", alts = [], parts = null, img = "", why = "" }) => {
    if (parts && parts.length) ({ a, alts = [] } = parts[0]);
    li.querySelector(".hmore").innerHTML = ""; answers(li);
    if (parts) parts.slice(1).forEach(x => addAnswer(li, x.a, x.alts || []));
    const box = li.querySelector('[data-f="q"]');
    box.innerHTML = rich(q, fmt); rtEmpty(box);
    li.querySelector('[data-f="a"]').value = a;
    li.querySelector('[data-f="alts"]').value = alts.join(", ");
    li.querySelector('[data-f="why"]').value = why.slice(0, WHY_MAX);
    setPic(li, img); need(li, "");
  };
  $app.querySelectorAll(".hrow").forEach(wire);
  const addRow = data => {
    const ol = document.getElementById("hqs"), k = ol.children.length;
    if (k >= 30) return;
    ol.insertAdjacentHTML("beforeend", qrow(k)); wire(ol.lastElementChild);
    if (data) fillRow(ol.lastElementChild, data);
    return ol.lastElementChild;
  };
  const written = li => !!(rtRead(li.querySelector('[data-f="q"]')).q || imgs.get(li) || [...li.querySelectorAll('[data-f="a"], [data-f="why"]')].some(x => x.value.trim()));
  wireUpload({ addRow, need, setPic, imgs, renumber, written });
  // nothing here is saved until it is published, so ask before leaving a half-written quiz
  const form = document.getElementById("hf"), gone = new AbortController();
  const unsaved = () => { if (!form.isConnected) { gone.abort(); return false; } return [...form.querySelectorAll(".hrow")].some(written); };
  window.addEventListener("beforeunload", e => { if (unsaved()) e.preventDefault(); }, { signal: gone.signal });
  document.addEventListener("click", e => {
    if (e.target.closest(".back, #lb, #sw") && unsaved() && !confirmBox("Leave this page? The quiz isn't published, so what you have written will be lost.")) { e.preventDefault(); e.stopPropagation(); }
  }, { capture: true, signal: gone.signal });
  document.getElementById("hadd").onclick = () => addRow();
  document.getElementById("hf").onsubmit = async e => {
    e.preventDefault();
    const err = document.getElementById("herr"); err.textContent = "";
    const title = document.getElementById("ht").value.trim();
    const open = new Date(document.getElementById("ho").value).getTime(), close = new Date(document.getElementById("hc").value).getTime();
    const qs = [], keys = [];
    for (const li of $app.querySelectorAll(".hrow")) {
      const { q, fmt } = rtRead(li.querySelector('[data-f="q"]')), why = li.querySelector('[data-f="why"]').value.trim(), as = [...li.querySelectorAll('[data-f="a"]')].map(x => x.value.trim());
      const a = as.join(", ");
      if (!q && !as.some(Boolean) && !why && !imgs.get(li)) continue;
      if (!q || !as.every(Boolean)) {
        const text = !q ? "Write the question here." : as.length > 1 ? "Fill the empty answer box, or remove it." : "Type the answer here.";
        need(li, text, q ? "a" : "q"); err.textContent = `Question ${+li.dataset.k + 1} isn't finished.`;
        return goFix(li, q ? [...li.querySelectorAll('[data-f="a"]')].find(x => !x.value.trim()) : li.querySelector('[data-f="q"]'));
      }
      const more = [...li.querySelectorAll('[data-f="alts"]')].map(x => x.value.split(",").map(y => y.trim()).filter(Boolean));
      const parts = as.map((x, j) => {
        const alts = [x, ...more[j]];
        // a person's surname is enough, as everywhere else
        const w = x.split(/\s+/); if (w.length >= 2 && w.length <= 4 && w.every(t => /^[A-Z]/.test(t)) && /\b(who|whom|whose)\b/i.test(q)) alts.push(w[w.length - 1]);
        return [...new Set(alts)];
      });
      const multi = parts.length > 1, alts = multi ? [a] : parts[0];
      qs.push({ q, ...(fmt.length ? { fmt } : {}), img: imgs.get(li) || "", ...(multi ? { parts: parts.length } : {}) }); keys.push({ a, alts, ...(multi ? { parts: JSON.stringify(parts) } : {}), kind: /^\d{3,4}$/.test(a) ? "year" : "entity", ...(why ? { why } : {}) });
    }
    if (!title) { err.textContent = "Give the quiz a title."; return; }
    if (qs.length < 3) { err.textContent = "Add at least 3 questions."; return; }
    if (!(close > open) || close < Date.now()) { err.textContent = "The closing time must be after the opening time and in the future."; document.getElementById("hc").focus(); return; }
    const quiz = { title, host: p, open, close, qs, created: Date.now() };
    if (JSON.stringify(quiz).length > 900000) { err.textContent = "The pictures are too big together. Remove a few and try again."; return; }
    const sv = document.getElementById("hsave"); sv.disabled = true; sv.textContent = "Publishing…";
    try { await store.createHosted(quiz, keys); home(); }
    catch (e2) { sv.disabled = false; sv.textContent = "Publish quiz"; err.textContent = e2.code === "permission-denied" ? "Hosting isn't switched on yet. Ask Sreehari to publish the new Firestore rules." : `Couldn't publish (${e2.code || e2.message}).`; }
  };
}
// "Start from a file": import.js reads the questions out of a Word, PDF or PowerPoint file and they fill the host form
const HOST_MAX = 30, HOST_BYTES = 760000;
function wireUpload({ addRow, need, setPic, imgs, renumber, written }) {
  const box = document.getElementById("hup"), fi = document.getElementById("hfi"), say = document.getElementById("hups"), btn = document.getElementById("hfile"), ol = document.getElementById("hqs");
  let lib = null, turn = 0;
  const show = (html, cls = "") => { say.className = `hup-s ${cls}`; say.innerHTML = html; say.hidden = !html; };
  const busy = (text, part) => show(`<span>${esc(text)}</span><span class="hbar"><i style="width:${Math.round(part * 100)}%"></i></span>`, "busy");
  btn.onclick = () => fi.click();
  fi.onchange = () => { const f = fi.files[0]; fi.value = ""; if (f) open(f); };
  box.ondragover = e => { e.preventDefault(); box.classList.add("over"); };
  box.ondragleave = e => { if (!box.contains(e.relatedTarget)) box.classList.remove("over"); };
  box.ondrop = e => { e.preventDefault(); box.classList.remove("over"); if (e.dataTransfer.files[0]) open(e.dataTransfer.files[0]); };
  async function open(file) {
    const my = ++turn; let quiz;
    btn.disabled = true; busy(`Opening ${file.name}`, 0.02);
    try {
      lib = lib || await import("./import.js?v=20261228g");
      quiz = await lib.readQuizFile(file, (text, part) => { if (my === turn) busy(text, part); });
    } catch (e) {
      if (my === turn) show(`<span>${esc(lib && e instanceof lib.QuizFileError ? e.message : `Couldn't read this file (${e.message}). Save it again and retry, or try a PDF of it.`)}</span>`, "bad");
      return;
    } finally { if (my === turn) btn.disabled = false; }
    if (my !== turn || !document.contains(box)) return;
    const n = quiz.items.length, filled = [...ol.children].filter(written).length;
    if (n <= HOST_MAX && !filled) return fill(quiz, quiz.items, file, true);
    // more than one quiz can hold, or questions already on the page: ask what to do
    const room = HOST_MAX - filled;
    show(`<b>${n} question${n === 1 ? "" : "s"} found in ${esc(file.name)}.</b>
      <div class="hpick">
        ${n > 1 ? `<label class="fine">Use <input class="hin" type="number" id="hpn" min="1" max="${Math.min(n, HOST_MAX)}" value="${Math.min(n, n > HOST_MAX ? 20 : n)}"></label>
        <label class="fine">Which ones <select class="hin" id="hpw"><option value="row">In order, starting at</option><option value="mix">Picked at random</option></select></label>
        <label class="fine" id="hpfl">Question <input class="hin" type="number" id="hpf" min="1" max="${n}" value="1"></label>` : ""}
      </div>
      <div class="actions">${filled ? `<button type="button" class="btn small" data-in="add"${room ? "" : " disabled"}>Add to my ${filled} question${filled === 1 ? "" : "s"}</button><button type="button" class="btn ghost small" data-in="new">Replace them</button>` : `<button type="button" class="btn small" data-in="new">Fill in the quiz</button>`}</div>
      ${n > HOST_MAX || n > room ? `<p class="fine">A quiz holds up to ${HOST_MAX} questions.</p>` : ""}`, "pick");
    const w = document.getElementById("hpw"), num = (id, lo, hi, d) => { const x = document.getElementById(id); return x ? Math.max(lo, Math.min(hi, Math.round(+x.value) || d)) : d; };
    if (w) w.onchange = () => { document.getElementById("hpfl").hidden = w.value === "mix"; };
    say.querySelectorAll("[data-in]").forEach(b => b.onclick = () => {
      const fresh = b.dataset.in === "new", count = Math.min(num("hpn", 1, Math.min(n, HOST_MAX), 1), fresh ? HOST_MAX : room);
      let list;
      if (w && w.value === "mix") {
        const ids = quiz.items.map((_, k) => k);
        for (let k = ids.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [ids[k], ids[j]] = [ids[j], ids[k]]; }
        list = ids.slice(0, count).sort((x, y) => x - y).map(k => quiz.items[k]);
      } else { const from = num("hpf", 1, n, 1) - 1; list = quiz.items.slice(from, from + count); }
      fill(quiz, list, file, fresh);
    });
  }
  async function fill(quiz, list, file, fresh) {
    const my = ++turn; btn.disabled = true;
    try {
      // several pictures share one quiz document, so they get smaller until they fit beside what is already there
      const old = fresh ? 0 : [...imgs.values()].reduce((s, u) => s + u.length, 0), sizes = [[640, 0.66], [560, 0.6], [480, 0.55], [400, 0.5], [320, 0.45]];
      const pics = [];
      for (const [side, q] of sizes) {
        for (let k = 0; k < list.length; k++) {
          if (list[k].pics.length) busy(`Adding pictures, question ${k + 1} of ${list.length}`, k / list.length);
          pics[k] = list[k].pics.length ? await lib.picture(list[k].pics, side, q) : "";
          if (my !== turn || !document.contains(box)) return;
        }
        if (old + pics.reduce((s, u) => s + u.length, 0) < HOST_BYTES) break;
      }
      for (const li of [...ol.children]) if (fresh || !written(li)) { imgs.delete(li); li.remove(); }
      renumber();
      const slides = [];
      let first = null, blank = 0, long = 0, lost = 0, media = list.filter(x => x.warn.includes("media")).length, got = 0;
      list.forEach((x, k) => {
        const li = addRow({ ...x, img: pics[k] });
        if (!li) return;
        if (pics[k]) got++; else if (x.pics.length) lost++;
        const w = x.warn, parts = (x.parts || []).some(p => p.a.length > 70);
        if (w.includes("answer")) { blank++; need(li, x.answerPics.length ? "The answer in the file is only a picture. Type it here." : "No answer found in the file. Type it here."); }
        else if (w.includes("long") || parts) { long++; need(li, "Players have to type this answer, so shorten it. The rest can go in the explanation."); }
        else if (!x.q) need(li, "This question had no words in the file. Type them in.", "q");
        if (w.includes("media")) need(li, `${li.querySelector(".hneed").textContent} The slide plays a video or sound, which a hosted quiz can't. Check that the question works without it.`.trim());
        if (!pics[k] && x.pics.length) need(li, `${li.querySelector(".hneed").textContent} Its picture is in a format browsers can't show, so add it by hand.`.trim());
        if (!li.querySelector(".hneed").hidden) first = first || li;
        if (x.answerPics.length && (w.includes("answer") || !pics[k])) slides.push([li, x.answerPics]);
      });
      const t = document.getElementById("ht"); if (!t.value.trim() || fresh) t.value = quiz.title;
      const bits = [blank && `${blank} need${blank === 1 ? "s" : ""} an answer`, long && `${long} ha${long === 1 ? "s" : "ve"} a long answer to shorten`, media && `${media} play${media === 1 ? "s" : ""} a video or sound`, lost && `${lost} picture${lost === 1 ? "" : "s"} couldn't be read`].filter(Boolean);
      show(`<b>${list.length} question${list.length === 1 ? "" : "s"} filled in from ${esc(file.name)}${got ? `, ${got} with a picture` : ""}.</b>
        <span>${bits.length ? `${bits.join(", ")}.` : "Read them through, set the opening and closing times, and publish."}</span>
        ${first ? `<button type="button" class="btn small" id="hfix">Go to the first one to fix</button>` : ""}`, bits.length ? "warn" : "ok");
      if (first) document.getElementById("hfix").onclick = () => {
        const li = ol.querySelector(".needs") || first; li.scrollIntoView({ behavior: "smooth", block: "start" });
        const x = li.classList.contains("needs-q") ? li.querySelector('[data-f="q"]') : [...li.querySelectorAll('[data-f="a"]')].find(x => !x.value.trim()) || li.querySelector('[data-f="a"]'); x.focus({ preventScroll: true });
      };
      // the picture from the answer slide, to read the answer off or to use with the question
      for (const [li, ps] of slides) {
        const u = await lib.picture(ps, 480, 0.6); if (!u || !document.contains(li)) continue;
        const d = li.querySelector(".hslide");
        d.innerHTML = `<p class="fine">On the answer slide. Players don't see this.</p><img alt="Picture from the answer slide"><button type="button" class="link">Use it as the question's picture</button>`;
        d.querySelector("img").src = u; d.hidden = false;
        d.querySelector("button").onclick = () => { setPic(li, u); d.hidden = true; };
      }
    } catch (e) { show(`<span>Couldn't fill in the quiz (${esc(e.message)}).</span>`, "bad"); }
    finally { if (my === turn) btn.disabled = false; }
  }
}
async function modHome() {
  header();
  document.body.dataset.page = "mod";
  loading();
  let data;
  try { data = await loadAll(); }
  catch (e) { $app.innerHTML = `<div class="notice">Can't reach the scoreboard (${esc(e.code || e.message)}).</div>`; return; }
  const { all, weeks, appeals } = data, d = today();
  const quizzes = [];
  for (const w of weeks) if (spState(w) !== "soon") quizzes.push({ sp: w, label: `${SPECIAL} · ${dayDate(w.day)}`, list: all.filter(a => special(a) && a.week === w.week && a.player !== SETTER) });
  for (let k = d; k >= 0 && k > d - 60; k--) quizzes.push({ day: k, label: `${dayLabel(k)}${k === d ? " (today)" : ""}`, list: all.filter(a => daily(a) && a.day === k) });
  const order = q => q.sp ? q.sp.day + 0.5 : q.day;
  quizzes.sort((x, y) => order(y) - order(x));
  $app.innerHTML = `
    <section class="hero">
      <div class="kicker">Moderator</div>
      <h1>The judge's bench.</h1>
      <p class="lede">You don't play. Decide appeals, and open any quiz to see everyone's answers and mark one right or wrong. Appeals on a hosted quiz go to its host.</p>
    </section>
    ${judgeList(appeals, MOD) || `<section><h2>Appeals to judge</h2><p class="muted">No appeals waiting.</p></section>`}
    <section id="modplay"><h2>Games</h2><p class="muted">Loading…</p></section>
    <section>
      <h2>Everyone's answers</h2>
      <ul class="voyages">${quizzes.map((q, i) => {
        const played = q.list.filter(a => a.cur >= 0).sort((x, y) => total(y) - total(x));
        return `<li><button class="voyage" data-q="${i}">
          <span class="v-date"><span class="v-day">${q.sp ? SPECIAL : `Day ${q.day + 1}`}</span>${dayDate(q.sp ? q.sp.day : q.day)}</span>
          <span class="v-body">${played.length ? played.map(a => `${esc(a.player)} ${a.done ? total(a) : "…"}`).join(" · ") : `<span class="muted">Nobody yet</span>`}</span>
          <span class="v-go">Answers →</span></button></li>`;
      }).join("")}</ul>
    </section>`;
  wireRules(MOD, modHome);
  $app.querySelectorAll("[data-q]").forEach(b => b.onclick = () => modQuiz(quizzes[+b.dataset.q]));
  modPlay(all);
}
// what each player has done in the practice games and with their flashcards
async function modPlay(all) {
  const box = document.getElementById("modplay"); if (!box) return;
  const rows = await Promise.all(PLAYERS.map(async p => {
    const g = await store.getPlay(p).catch(e => ({ err: e }));
    return { p, g };
  }));
  if (rows.every(r => r.g && r.g.err)) {
    box.innerHTML = `<h2>Games</h2><p class="muted">Can't read these yet. Sreehari needs to publish the latest Firestore rules.</p>`;
    return;
  }
  const ago = t => !t ? "–" : fmtAt(t);
  const games = Object.keys(GAMES);
  const gameRows = rows.map(({ p, g }) => {
    const list = g && !g.err ? games.filter(k => g[k]).map(k => ({ k, ...g[k] })) : [];
    const n = list.reduce((s, x) => s + x.n, 0), r = list.reduce((s, x) => s + x.r, 0);
    return `<tr><td>${esc(p)}</td><td class="num">${n || "–"}</td><td class="num">${n ? Math.round(100 * r / n) + "%" : "–"}</td>
      <td>${list.length ? list.sort((x, y) => y.n - x.n).map(x => `${esc(gameTitle(x.k))} <b>${x.r}/${x.n}</b>${x.best ? ` (best run ${x.best})` : ""}`).join(" · ") : `<span class="muted">No games yet</span>`}</td>
      <td>${ago(list.reduce((t, x) => Math.max(t, x.t || 0), 0))}</td></tr>`;
  }).join("");
  box.innerHTML = `<h2>Games</h2>
    <div class="tablewrap"><table class="ledger modt"><thead><tr><th>Player</th><th class="num">Rounds</th><th class="num">Right</th><th>By game</th><th>Last played</th></tr></thead><tbody>${gameRows}</tbody></table></div>
    <p class="fine">Counted from 15 Dec. Earlier practice rounds weren't saved anywhere.</p>`;
}
async function modQuiz(quiz) {
  header();
  document.body.dataset.page = "mod";
  loading();
  const { all, raw, appeals } = await loadAll();
  const list = all.filter(a => quiz.sp ? special(a) && a.week === quiz.sp.week && a.player !== SETTER : daily(a) && a.day === quiz.day)
    .filter(a => a.cur >= 0).sort((x, y) => PLAYERS.indexOf(x.player) - PLAYERS.indexOf(y.player));
  const qs = quiz.sp ? await specialQuestions(quiz.sp.week) : await dayQuestions(quiz.day);
  const rawOf = id => raw.find(a => a.id === id);
  const ruling = (a, k) => appeals.find(x => x.attempt === a.id && x.k === k);
  const row = (a, k) => {
    const g = a.given[k], answered = a.done || k < a.cur, x = ruling(a, k), was = rawOf(a.id).ok[k];
    let tag = !answered ? `<span class="muted">${a.sheet ? "still playing" : "not answered yet"}</span>`
      : rowTag(a, k) + claimTag(a, k);
    if (x && x.status === "open") tag += ` <span class="ap-open">· appealed</span>`;
    if (x && x.status === "accepted" && !was) tag += ` <span class="muted">· marked right by ${esc(x.by)}</span>`;
    // mark a wrong answer right, or undo that; answers the grader itself marked right stay right
    const btn = !a.done || (was && !claimedBoxes(a, k).length) || (x && x.grant) ? ""
      : a.ok[k] ? `<button class="link" data-mark="rejected" data-a="${esc(a.id)}" data-k="${k}">Undo</button>`
      : g ? `<button class="btn ghost small" data-mark="accepted" data-a="${esc(a.id)}" data-k="${k}">Mark right</button>` : "";
    return `<li class="mod-row"><span class="mod-p">${esc(a.player)}</span><span class="mod-g">${g ? saidHtml(g, partsFor(a, qs[k]), markerOf(a), claimedBoxes(a, k)).replace(/^<b>(.*)<\/b>$/s, "$1") : "–"}</span><span class="mod-t">${tag}</span><span class="mod-b">${btn}</span></li>`;
  };
  $app.innerHTML = `
    <section class="hero">
      <div class="kicker">Moderator · ${esc(quiz.label)}</div>
      <h1>Everyone's answers</h1>
      ${list.length ? `<p class="fine">${list.map(a => `${esc(a.player)} <b>${a.done ? total(a) : "playing"}</b>`).join(" · ")}</p>` : `<p class="muted">Nobody has played this one yet.</p>`}
      <div class="actions"><button class="btn ghost back" id="back">Back</button></div>
    </section>
    ${qCards(qs, (q, k) => `${ansBlock(q)}
      ${list.length ? `<ul class="mod-rows">${list.map(a => row(a, k)).join("")}</ul>` : ""}`)}`;
  backBtns();
  $app.querySelectorAll("[data-mark]").forEach(b => b.onclick = async () => {
    const a = list.find(x => x.id === b.dataset.a), k = +b.dataset.k, q = qs[k];
    b.disabled = true;
    try {
      await store.judge({ attempt: a.id, k, player: a.player, given: a.given[k], q: q.q, a: q.a, label: quiz.label,
        status: b.dataset.mark, by: MOD, mod: true });
      modQuiz(quiz);
    } catch (e) {
      b.disabled = false;
      alertBox(e.code === "permission-denied" ? "The new Firestore rules aren't published yet." : `Couldn't save that (${e.code || e.message}).`);
    }
  });
}

// ---------- flashcards: every missed question becomes a card, reviewed Anki-style ----------
// Spaced repetition (SM-2, like Anki): Again / Hard / Good / Easy set when the card comes back.
// Card state: magellan:srs:<player> = { "<attempt id>:<k>": { due, ivl, ease, reps, t } } on this device,
// mirrored to Firestore cards/{player} so phone and computer agree. t = when the card was last rated; newest wins.
const DAY = 86400000, MIN = 60000;
const srsKey = p => `magellan:srs:${p}`;
const loadSrs = p => JSON.parse(localStorage.getItem(srsKey(p)) || "{}");
let srsPush = Promise.resolve();
const saveSrs = (p, st) => {
  localStorage.setItem(srsKey(p), JSON.stringify(st));
  srsPush = srsPush.then(() => store.saveCards(p, st)).catch(() => {});
};
// merge this device's cards with the saved copy, keeping whichever rating is newer for each card
async function syncSrs(p) {
  if (!p || p === MOD) return;
  let remote;
  try { await srsPush; remote = await store.getCards(p); } catch (e) { return; }
  if (!remote) return;
  const local = loadSrs(p);
  for (const id of oldRemoved(p)) if (!local[id]) local[id] = { removed: true, due: Infinity, t: 0 };
  const out = { ...remote };
  let changed = false;
  // days on which every due card was cleared: keep the days from both copies
  const days = [...new Set([...((remote._cleared || {}).days || []), ...((local._cleared || {}).days || [])])].sort((x, y) => x - y);
  if (days.length) {
    const t = Math.max((remote._cleared || {}).t || 0, (local._cleared || {}).t || 0);
    if (JSON.stringify(days) !== JSON.stringify((remote._cleared || {}).days || [])) changed = true;
    out._cleared = { t, days };
  }
  for (const [id, c] of Object.entries(local)) {
    if (id === "_cleared") continue;
    const r = remote[id];
    if (!r || (c.t || 0) > (r.t || 0)) { out[id] = c; if (JSON.stringify(r) !== JSON.stringify(c)) changed = true; }
  }
  localStorage.setItem(srsKey(p), JSON.stringify(out));
  if (changed) { try { await store.saveCards(p, out); } catch (e) {} }
}
// cards removed with the older "Got it, remove" button stay removed
const oldRemoved = p => new Set(JSON.parse(localStorage.getItem(`magellan:cards-removed:${p}`) || "[]"));
// finished quizzes only, so nobody gets cards for a set they're still playing
const missed = (all, p, st = loadSrs(p), gone = oldRemoved(p)) => {
  const out = [];
  for (const a of all) {
    if (a.player !== p || !a.done || !(daily(a) || special(a)) || (special(a) && p === SETTER)) continue;
    a.ok.forEach((o, k) => {
      const id = `${a.id}:${k}`;
      if (o || gone.has(id) || (st[id] && st[id].removed)) return;
      const c = st[id] ? { ...st[id] } : null;
      // day-long intervals always unlock at the 4 AM boundary (also fixes cards saved before this rule)
      if (c && c.ivl >= 1) c.due = CARD_DAY0 + Math.floor((c.due - CARD_DAY0) / DAY) * DAY;
      out.push({ at: a, k, id, s: c });
    });
  }
  // every question of a quiz this player hosted goes into their own deck too
  for (const h of hostedCache || []) {
    if (h.host !== p || !h.keys) continue;
    const at = { id: `host-${h.id}`, mode: "hosted", hid: h.id, player: p, host: true, n: h.qs.length, given: [], ok: [], done: true };
    h.qs.forEach((_, k) => {
      const id = `${at.id}:${k}`;
      if (gone.has(id) || (st[id] && st[id].removed)) return;
      const c = st[id] ? { ...st[id] } : null;
      if (c && c.ivl >= 1) c.due = CARD_DAY0 + Math.floor((c.due - CARD_DAY0) / DAY) * DAY;
      out.push({ at, k, id, s: c });
    });
  }
  return out;
};
const isDue = (c, now = Date.now()) => !c.s || c.s.due <= now;
// what each answer would do to a card: returns its next state
function schedule(s, grade) {
  const cur = s || { ivl: 0, ease: 2.5, reps: 0 };
  let { ivl, ease, reps } = cur;
  if (grade === "again") return { ivl: 0, ease: Math.max(1.3, ease - 0.2), reps: 0, due: Date.now() + 10 * MIN, lapse: true };
  if (grade === "hard") { ease = Math.max(1.3, ease - 0.15); ivl = reps === 0 ? 1 : Math.max(1, Math.round(ivl * 1.2)); }
  if (grade === "good") ivl = reps === 0 ? 1 : reps === 1 ? 3 : Math.max(ivl + 1, Math.round(ivl * ease));
  if (grade === "easy") { ivl = reps === 0 ? 4 : Math.max(ivl + 2, Math.round(ivl * ease * 1.3)); ease += 0.15; }
  return { ivl, ease, reps: reps + 1, due: studyDayStart(ivl) };
}
// like Anki, a new study day starts at 4:00 AM India time: a card due in N days unlocks at 4 AM, N days from now
const CARD_DAY0 = Date.UTC(2026, 11, 12, 22, 30);   // 13 Dec 2026, 4:00 AM IST
const studyDayStart = n => CARD_DAY0 + (Math.floor((Date.now() - CARD_DAY0) / DAY) + n) * DAY;
const fmtIvl = n => n.lapse ? "10 min" : n.ivl === 1 ? "1 day" : n.ivl < 30 ? `${n.ivl} days` : n.ivl < 365 ? `${Math.round(n.ivl / 30)} mo` : `${(n.ivl / 365).toFixed(1)} yr`;
const fmtWhen = ms => {
  if (ms - Date.now() < 3600e3) return "within the hour";
  const d = Math.round((ms - studyDayStart(0)) / DAY);
  return d <= 1 ? (ms === studyDayStart(1) ? "at 4:00 AM" : `at ${fmtIST(ms).split(", ").pop()}`) : `in ${d} days, at 4:00 AM`;
};

// clearing streak: study days (4 AM to 4 AM) on which every due card was done, counted back from today
const studyDayNo = (ms = Date.now()) => Math.floor((ms - CARD_DAY0) / DAY);
function markCleared(p) {
  const st = loadSrs(p), c = st._cleared || { days: [] }, d = studyDayNo();
  if (c.days.includes(d)) return;
  st._cleared = { t: Date.now(), days: [...c.days, d].slice(-400) };
  saveSrs(p, st);
}
function clearStreak(p) {
  const days = new Set(((loadSrs(p)._cleared || {}).days) || []);
  let k = studyDayNo(); if (!days.has(k)) k--;
  let n = 0; while (days.has(k)) { n++; k--; }
  return n;
}
function cardsBox(all, p) {
  const deck = missed(all, p), due = deck.filter(c => isDue(c));
  if (deck.length && !due.length) markCleared(p);
  const run = clearStreak(p), best = (() => { let b = 0, r = 0, prev = -2; for (const x of ((loadSrs(p)._cleared || {}).days || [])) { r = x === prev + 1 ? r + 1 : 1; prev = x; b = Math.max(b, r); } return b; })();
  const streakLine = deck.length ? `<p class="fine">Due cards cleared <b>${run}</b> day${run === 1 ? "" : "s"} in a row${best > run ? ` · best ${best}` : ""}. Clear every due card before 4:00 AM to keep it going.</p>` : "";
  const next = deck.filter(c => !isDue(c)).map(c => c.s.due).sort((x, y) => x - y)[0];
  const fresh = due.filter(c => !c.s).length;
  return `<section class="cards-box">
      <h2>Flashcards</h2>
      ${!deck.length ? `<p class="muted">No cards yet. Every question you miss turns into a flashcard here.</p>`
        : due.length ? `<p class="lede"><b>${due.length}</b> due now${fresh ? ` (${fresh} new)` : ""} · ${deck.length} in your deck. Rate each one and it comes back just before you'd forget it.</p>
      <div class="actions"><button class="btn ghost" id="cards">Study ${due.length} card${due.length === 1 ? "" : "s"}</button></div>`
        : `<p class="lede">All caught up. ${deck.length} card${deck.length === 1 ? "" : "s"} in your deck, next one due ${fmtWhen(next)}.</p>`}
      ${streakLine}
    </section>`;
}
async function flashcards(all, p) {
  header();
  document.body.dataset.page = "cards";
  loading("Shuffling the deck…");
  await syncSrs(p);
  const queue = missed(all, p).filter(c => isDue(c));
  // cards seen before first (oldest due), then new ones shuffled
  const seen = queue.filter(c => c.s).sort((x, y) => x.s.due - y.s.due), fresh = queue.filter(c => !c.s);
  for (let i = fresh.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [fresh[i], fresh[j]] = [fresh[j], fresh[i]]; }
  const q0 = [...seen, ...fresh];
  const qsOf = new Map();
  await Promise.all([...new Set(q0.map(c => c.at))].map(async at => qsOf.set(at.id, await quizQuestions(at))));
  const st = loadSrs(p), total0 = q0.length;
  let done = 0;
  const show = () => {
    if (!q0.length) {
      markCleared(p);
      const run = clearStreak(p);
      $app.innerHTML = `<section class="hero center">
        <div class="kicker">Flashcards</div>
        <h1>All caught up.</h1>
        <p class="lede">${done} review${done === 1 ? "" : "s"} done. Each card comes back when it's due.</p>
        <p class="fine">Due cards cleared ${run} day${run === 1 ? "" : "s"} in a row.</p>
        <div class="actions center"><button class="btn ghost back">Back to the deck</button></div>
      </section>`;
      return backBtns();
    }
    const c = q0[0], q = qsOf.get(c.at.id)[c.k], g = c.at.given[c.k], s = st[c.id] || null;
    const grades = ["again", "hard", "good", "easy"].map(gr => [gr, schedule(s, gr)]);
    $app.innerHTML = `
      <div class="qbar"><div class="kicker">${s ? "Review" : "New card"} <span class="of">· ${q0.length} left</span></div>
        <button class="link back">Done</button></div>
      <div class="timer"><div style="width:${total0 ? Math.round(100 * done / (done + q0.length)) : 0}%"></div></div>
      <div class="card">
        <div class="card-src">${esc(atLabel(c.at))} · question ${c.k + 1}</div>
        ${cat(q.c)}
        ${qbox(q)}${pics(q)}
        <div class="card-back" id="back" hidden>
          ${ansBlock(q)}
          <div class="given"><span class="you">${c.at.host ? "From the quiz you hosted" : g ? `In the quiz you said <b>${esc(g)}</b>` : "You passed in the quiz"}</span></div>
        </div>
      </div>
      <div class="actions" id="front-act"><button class="btn" id="flip">Show answer</button></div>
      <div id="back-act" hidden>
        <div class="grades">${grades.map(([gr, n]) => `<button class="grade g-${gr}" data-g="${gr}"><b>${gr[0].toUpperCase() + gr.slice(1)}</b><span>${fmtIvl(n)}</span></button>`).join("")}</div>
        <p class="fine center"><button class="link" id="rm">Remove this card for good</button></p>
      </div>`;
    backBtns();
    const flip = () => {
      document.getElementById("back").hidden = false;
      document.getElementById("front-act").hidden = true;
      document.getElementById("back-act").hidden = false;
    };
    document.getElementById("flip").onclick = flip;
    $app.querySelectorAll("[data-g]").forEach(b => b.onclick = () => {
      const n = schedule(s, b.dataset.g);
      st[c.id] = { due: n.due, ivl: n.ivl, ease: n.ease, reps: n.reps, t: Date.now() };
      saveSrs(p, st);
      q0.shift(); done++;
      if (n.lapse) q0.push({ ...c, s: st[c.id] });   // "Again" comes back later in this session
      show();
    });
    document.getElementById("rm").onclick = () => {
      st[c.id] = { ...(st[c.id] || {}), removed: true, due: Infinity, t: Date.now() };
      saveSrs(p, st); q0.shift(); done++; show();
    };
  };
  show();
}

// ---------- practice games: unlimited, no timer, not on any leaderboard ----------
// Map shapes come from Natural Earth and US Census outlines; films are IMDb's top 500 by rating (tools/games/build_games.py).
const GAMES = {
  states: { file: "states", map: "US", title: "US states", ask: "Which state is filled in?", blurb: "Name the state filled in on the US map, or find it." },
  china: { file: "china", map: "China", title: "China provinces", ask: "Which province or region is filled in?", blurb: "Provinces, regions, municipalities, Hong Kong and Macao." },
  japan: { file: "japan", map: "Japan", title: "Japan prefectures", ask: "Which prefecture is filled in?", blurb: "All 47 prefectures, Okinawa in the box." },
  italy: { file: "italy", map: "Italy", title: "Italy regions", ask: "Which region is filled in?", blurb: "The 20 regions of Italy." },
  france: { file: "france", map: "France", title: "France regions", ask: "Which region is filled in?", blurb: "The 13 regions of mainland France and Corsica." },
  uk: { file: "uk", map: "UK", title: "UK nations and regions", ask: "Which part of the UK is filled in?", blurb: "Scotland, Wales, Northern Ireland and the 9 regions of England." },
  straits: { file: "straits", title: "Straits", ask: "Which strait is marked?", blurb: "Name the strait shown in blue or ringed in red." },
  seas: { file: "seas", title: "Seas", ask: "Which sea is this?", blurb: "Name the sea shown in blue." },
  books: { file: "books", title: "Literature", ask: "Which work is this?", blurb: "Great books and plays. Name the work from its year and story." },
  elements: { file: "elements", title: "Elements", ask: "Which element is this?", blurb: "Name the element from its number, discovery and name story." },
  animals: { file: "animals", title: "Wild animals", ask: "Which animal is this?", blurb: "Name the wild animal from its photo." },
  nhl: { file: "nhl", title: "NHL logos", ask: "Which NHL team's logo is this?", blurb: "Name the ice hockey team from its logo. Lettering is covered up." },
  nfl: { file: "nfl", title: "NFL logos", ask: "Which NFL team's logo is this?", blurb: "Name the American football team from its logo. Lettering is covered up." },
  flags: { file: "flags", title: "Flags", ask: "Whose flag is this?", blurb: "Name the country from its flag." },
  films: { file: "films", title: "Movie freak", ask: "Which film is this?", blurb: "IMDb's top 500 films. Name the film from its year and story." },
  hitchcock: { file: "hitchcock", title: "Hitchcock", ask: "Which Hitchcock film is this?", blurb: "All 44 of his sound films. Name the film from its year, story and stars." },
};
const gameCache = {};
// map games can be played two ways: name the filled-in place, or find a named place on the map
const gameMode = (g, v) => { const k = `magellan:game:${g}:mode`; if (v) localStorage.setItem(k, v); return GAMES[g] && GAMES[g].map && localStorage.getItem(k) === "find" ? "find" : "name"; };
const gameTitle = k => { const [g, m] = k.split(":"); return GAMES[g] ? GAMES[g].title + (m === "find" ? " (find it)" : "") : k; };
const gameBest = (g, v) => { const k = `magellan:game:${g}:best`; if (v != null) localStorage.setItem(k, v); return +(localStorage.getItem(k) || 0); };
const GAME_SHELVES = [["Maps", ["states", "china", "japan", "italy", "france", "uk", "straits", "seas"]],
  ["Picture rounds", ["flags", "animals", "nhl", "nfl"]], ["Stories and science", ["films", "hitchcock", "books", "elements"]]];
function gamesBox() {
  return `<section>
      <h2>Games</h2>
      <p class="lede">Practice as much as you like. No timer, no leaderboard.</p>
      ${GAME_SHELVES.map(([name, keys]) => `<h3>${name}</h3><div class="games">${keys.map(k => [k, GAMES[k]]).map(([k, g]) => `<button class="game-btn" data-game="${k}">
        <img src="art/games/${k}.svg" alt="" loading="lazy"><span class="gb-text"><b>${esc(g.title)}</b><span>${esc(g.blurb)}</span></span>
        ${gameBest(k) ? `<span class="gb-best">Best run <b>${gameBest(k)}</b></span>` : ""}</button>`).join("")}</div>`).join("")}
    </section>`;
}
// every round is counted (rounds, right, best run, last played) and saved for the player so the Moderator can see it
const playKey = p => `magellan:play:${p}`;
let playTimer = null, playLoaded = null;
async function notePlay(g, ok) {
  const p = me(); if (!p || p === MOD) return;
  const k = playKey(p);
  if (playLoaded !== p) {
    // start from the saved copy, so two devices add up rather than overwrite
    const remote = await store.getPlay(p).catch(() => null), local = JSON.parse(localStorage.getItem(k) || "{}");
    const m = { ...(remote || {}) };
    for (const [x, v] of Object.entries(local)) if (!m[x] || (v.t || 0) > (m[x].t || 0)) m[x] = v;
    localStorage.setItem(k, JSON.stringify(m)); playLoaded = p;
  }
  const all = JSON.parse(localStorage.getItem(k) || "{}");
  const r = all[g] || { n: 0, r: 0, best: 0, t: 0 };
  r.n++; if (ok) r.r++; r.best = Math.max(r.best, gameBest(g)); r.t = Date.now();
  all[g] = r; localStorage.setItem(k, JSON.stringify(all));
  clearTimeout(playTimer);
  playTimer = setTimeout(() => store.savePlay(p, JSON.parse(localStorage.getItem(k) || "{}")).catch(() => {}), 1500);
}
// a shuffled deck per game, kept on this device, so nothing repeats until you've seen every one
function gameDeck(g, n) {
  const k = `magellan:game:${g}:deck`;
  const fresh = () => { const d = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; };
  let d = JSON.parse(localStorage.getItem(k) || "[]").filter(i => i < n);
  // a new shuffle starts as soon as the last one runs out, also in the middle of a session
  return { next: () => { if (!d.length) d = fresh(); const i = d.shift(), pos = n - d.length; if (d.length) localStorage.setItem(k, JSON.stringify(d)); else localStorage.removeItem(k); return [i, pos]; } };
}
function gamePicture(g, it) {
  if (g === "elements") return `<div class="film el"><div class="el-z">${it.z}</div><div class="el-l">Atomic number</div>
      <dl class="el-f"><dt>Discovered</dt><dd>${esc(it.y)}</dd><dt>Named after</dt><dd>${esc(it.why)}</dd></dl></div>`;
  if (g === "animals") return `<img class="ganimal" src="data/games/animals/${it.img}" alt="A wild animal">`;
  if (g === "nhl" || g === "nfl") return `<img class="glogo" src="data/games/logos/${it.q}" alt="A team logo">`;
  if (g === "flags") return `<img class="gflag" src="data/games/flags/${it.f}.webp" alt="A flag">`;
  if (g === "films" || g === "books" || g === "hitchcock") return `<div class="film"><div class="film-t${String(it.y).length > 6 ? " small" : ""}">${esc(String(it.y))}</div>
      ${it.p ? `<p class="film-p">${esc(it.p)}</p>` : ""}
      ${g === "hitchcock" ? `<div class="film-c">Starring <b>${it.c.map(esc).join(", ")}</b></div>` : ""}</div>`;
  if (GAMES[g].map) {
    // find mode: nothing filled in, every place is clickable and tiny ones get a ring you can click
    const all = gameCache[g], v = gameCache[g + ":view"], find = gameMode(g) === "find";
    return `<svg class="gmap usmap${find ? " findmap" : ""}" viewBox="${v.view}" role="img" aria-label="Map of ${esc(GAMES[g].map)}">${v.insets ? `<path class="us-inset" d="${v.insets}"/>` : ""}${all.map((x, i) => `<path data-i="${i}" class="${!find && x === it ? "us-hit" : "us-st"}" d="${x.d}"/>`).join("")}${find ? all.map((x, i) => x.ring ? `<circle data-i="${i}" class="gm-ring pick" cx="${x.ring[0]}" cy="${x.ring[1]}" r="13"/>` : "").join("") : it.ring ? `<circle class="gm-ring" cx="${it.ring[0]}" cy="${it.ring[1]}" r="16"/>` : ""}</svg>`;
  }
  return `<svg class="gmap" viewBox="0 0 ${it.w} ${it.h}" role="img" aria-label="Map"><rect width="${it.w}" height="${it.h}" class="gm-sea"/><path class="gm-land" d="${it.land}"/>${it.sea ? `<path class="gm-hit" d="${it.sea}"/>` : ""}${it.ring ? `<circle class="gm-ring" cx="${it.ring[0]}" cy="${it.ring[1]}" r="${Math.max(10, it.w / 28)}"/>` : ""}</svg>`;
}
// capital, largest city and a short note for a place on a map game
function mapFacts(g, it) {
  const c = it.cap, b = it.big;
  const line = c && b ? (c === b ? `Capital and largest city <b>${esc(c)}</b>` : `Capital <b>${esc(c)}</b> · Largest city <b>${esc(b)}</b>`)
    : c ? `Capital <b>${esc(c)}</b>` : b ? `Largest city <b>${esc(b)}</b>` : "";
  const note = it.note || (g === "states" && !c ? "Seat of the US government, not a state" : "");
  return `${note ? `<div class="facts-s">${esc(note)}</div>` : ""}${line ? `<div class="facts-s">${line}</div>` : ""}`;
}
const oscarList = ow => `<ul class="oscars">${ow.map(w => { const [k, ...v] = w.split(": "); return `<li><b>${esc(k)}</b>${v.length ? ` · ${esc(v.join(": "))}` : ""}</li>`; }).join("")}</ul>`;
const GUNIT = { states: "State", china: "Province", japan: "Prefecture", italy: "Region", france: "Region", uk: "Region", flags: "Flag", straits: "Strait", seas: "Sea", films: "Film", hitchcock: "Film", elements: "Element", books: "Book", animals: "Animal", nhl: "Team", nfl: "Team" };
async function game(g) {
  header();
  const G = GAMES[g];
  loading();
  try {
    if (!gameCache[g]) { const j = await fetch(`data/games/${G.file}.json?v=11`).then(r => r.json()); gameCache[g] = j.items; if (G.map) gameCache[g + ":view"] = j; }
  }
  catch (e) { $app.innerHTML = `<div class="notice">Couldn't load the game. Check your connection.</div>`; return; }
  const items = gameCache[g], deck = gameDeck(g, items.length);
  const names = new Set(items.flatMap(it => it.alts || [it.n]).map(norm));
  let right = 0, played = 0, streak = 0;
  const find = gameMode(g) === "find", gk = find ? g + ":find" : g;
  const round = () => {
    const [ix, pos] = deck.next(), it = items[ix];
    $app.innerHTML = `
      <div class="qbar"><div class="kicker">${esc(G.title)}</div><div><button class="link" id="greset">Start over</button> <button class="link back">Done</button></div></div>
      ${G.map ? `<div class="gmode" role="group" aria-label="How to play"><button class="${find ? "" : "on"}" data-mode="name">Name it</button><button class="${find ? "on" : ""}" data-mode="find">Find it on the map</button></div>` : ""}
      <p class="fine gscore">${GUNIT[g] || "Round"} ${pos} of ${items.length} · ${played ? `${right} of ${played} right` : "Unlimited play"} · streak ${streak} · best ${gameBest(gk)}</p>
      <div class="gplay"><div class="gpic g-${g}">${gamePicture(g, it)}</div><div class="gside">
      <div class="q">${find ? `Where is <b>${esc(it.n)}</b>?` : esc(G.ask)}</div>
      ${find ? `<p class="fine findhint">Click it on the map. Tiny places have a red ring you can click.</p>
      <form id="gf" class="answer" autocomplete="off"><div class="actions"><button class="btn ghost" type="button" id="gskip">Pass</button></div></form>` : `
      <form id="gf" class="answer" autocomplete="off">
        <input type="text" id="gans" placeholder="${g === "films" || g === "hitchcock" ? "Film name" : g === "books" ? "Title" : g === "animals" ? "Animal name" : g === "nhl" || g === "nfl" ? "Team name" : "Your answer"}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send">
        <div class="actions"><button class="btn ghost" type="button" id="gskip">Pass</button><button class="btn" type="submit">Enter</button></div>
      </form>`}
      <div id="gres" hidden></div></div></div>`;
    document.body.dataset.page = "game";
    backBtns();
    // a fresh shuffle from 1, with this session's score cleared (best run is kept)
    document.getElementById("greset").onclick = () => { localStorage.removeItem(`magellan:game:${g}:deck`); game(g); };
    document.querySelectorAll(".gmode button").forEach(b => b.onclick = () => { gameMode(g, b.dataset.mode); game(g); });
    const $in = document.getElementById("gans"); if ($in) $in.focus();
    let done = false;
    const finish = (given, clicked) => {
      if (done) return; done = true;
      let ok, extra = "";
      ok = find ? clicked != null && items[clicked] === it : check(given, { alts: it.alts || [it.n], k: "entity" }, names);
      if (find) {
        // show where it was (green) and, if wrong, where you clicked (red)
        const svg = document.querySelector(".findmap"); svg.classList.add("over"); document.querySelector(".findhint").hidden = true;
        svg.querySelector(`path[data-i="${ix}"]`).classList.add("mp-ok");
        if (clicked != null && !ok) svg.querySelector(`path[data-i="${clicked}"]`).classList.add("mp-bad");
        if (it.ring) svg.querySelector(`circle[data-i="${ix}"]`)?.classList.add("ring-ok");
        given = clicked != null ? items[clicked].n : "";
      }
      played++; if (ok) { right++; streak++; if (streak > gameBest(gk)) gameBest(gk, streak); } else streak = 0;
      notePlay(gk, ok);
      document.getElementById("gf").hidden = true;
      const r = document.getElementById("gres"); r.hidden = false;
      r.innerHTML = `<div class="verdict ${ok ? "hit" : "miss"}">${ok ? "Correct" : given ? "Wrong" : "Passed"}${extra}</div>
        <div class="ans">Answer <b>${esc(it.n)}</b>${it.en ? ` <span class="full">(${esc(it.en)})</span>` : ""}</div>
        ${g === "films" ? `<div class="facts-s">Directed by <b>${esc(it.d)}</b></div>
        ${it.c && it.c.length ? `<div class="facts-s">Starring <b>${it.c.map(esc).join(", ")}</b></div>` : ""}
        <div class="facts-s">${esc(it.g)}</div>
        <div class="facts-s">${it.o ? `Won <b>${it.o} Oscar${it.o === 1 ? "" : "s"}</b>` : "No Oscar wins"}${it.on ? ` from ${it.on} nomination${it.on === 1 ? "" : "s"}` : ""} · IMDb ${it.r}</div>
        ${it.ow ? oscarList(it.ow) : ""}` : ""}
        ${g === "hitchcock" ? `${it.cameo ? `<div class="facts-s">Hitchcock's cameo <b>${esc(it.cameo)}</b></div>` : ""}
        ${it.ow ? `<div class="facts-s">Won <b>${it.ow.length} Oscar${it.ow.length === 1 ? "" : "s"}</b></div>${oscarList(it.ow)}` : ""}` : ""}
        ${g === "books" ? `<div class="facts-s">By <b>${esc(it.a)}</b></div>` : g === "elements" ? `<div class="facts-s">Symbol <b>${esc(it.s)}</b></div>` : g === "flags" ? `<div class="facts-s">Capital <b>${esc(it.cap)}</b> · ${esc(it.cont)}</div>` : G.map ? mapFacts(g, it) : it.between ? `<div class="facts-s">Between <b>${esc(it.between)}</b></div><div class="facts-s">Links ${esc(it.links)}</div>` : it.borders ? `<div class="facts-s">Bordered by <b>${esc(it.borders)}</b></div>` : ""}
        ${g === "nhl" || g === "nfl" ? `${it.q !== it.img ? `<img class="glogo small" src="data/games/logos/${it.img}" alt="">` : ""}<p class="trivia">${esc(it.t)}</p>` : ""}
        ${g === "animals" ? `<p class="trivia">${esc(it.t)}</p><div class="credit">Photo: <a href="${esc(it.src)}" target="_blank" rel="noopener">${esc(it.cr)}</a></div>` : ""}
        ${given && !ok ? `<div class="given">${find ? "You clicked" : "You said"} <b>${esc(given)}</b></div>` : ""}
        <div class="actions"><button class="btn" id="gnext">Next</button></div>`;
      const nx = document.getElementById("gnext"); nx.focus(); nx.onclick = round;
    };
    document.getElementById("gf").onsubmit = e => { e.preventDefault(); if (!$in) return; const v = $in.value.trim(); if (v) finish(v); };
    document.getElementById("gskip").onclick = () => finish("");
    if (find) document.querySelector(".findmap").addEventListener("click", e => { const t = e.target.closest("[data-i]"); if (t) finish("", +t.dataset.i); });
  };
  round();
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

// a tapped reminder opens the site on that quiz's section
const goPane = new URLSearchParams(location.search).get("go");
if (goPane) { sessionStorage.setItem("magellan:pane", goPane); history.replaceState(null, "", location.pathname); }

(async function main() {
  try {
    [store, meta, topicSize, PARTS] = await Promise.all([openStore(), fetch("data/meta.json", { cache: "no-cache" }).then(r => r.json()),
      fetch("data/topics/index.json", { cache: "no-cache" }).then(r => r.json()).catch(() => ({})),
      fetch("data/parts.json", { cache: "no-cache" }).then(r => r.json()).catch(() => ({}))]);
  } catch (e) {
    $app.innerHTML = `<div class="notice">Could not load the quiz: ${esc(e.message)}</div>`;
    return;
  }
  // with Firebase, the signed-in account decides who you are (a saved name alone isn't enough)
  if (store.shared) {
    const who = await store.auth.ready();
    let p = who && [...PLAYERS, MOD].find(x => x.toLowerCase() === who);
    if (!p && guestHid && isGuest(who)) p = who;
    if (guestHid && p === MOD) p = null;
    if (p) localStorage.setItem("quizgang:me", p); else localStorage.removeItem("quizgang:me");
  } else if (!guestHid && isGuest(me())) localStorage.removeItem("quizgang:me");
  if (isGuest(me())) { const n = localStorage.getItem(`magellan:name:${me()}`); if (n) NAMES[me()] = n;
  }
  me() ? home() : pick();
})();
