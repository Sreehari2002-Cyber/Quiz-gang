import { openStore } from "./store.js";
import { check } from "./grade.js";

const PLAYERS = ["Vahid", "Jameer", "Akhil", "Ameen", "Nadeem", "Sreehari"];
const PER_QUIZ = 10;
const SECONDS = 60;
// Speed scoring: a correct answer within 30 s earns 10 points, then 1 point less for every
// further 5 seconds (30-35 s: 9 ... 55-60 s: 4). Wrong or no answer: 0.
const FULL_SECS = 30, MAX_PTS = 10;
const pointsFor = secs => Math.max(0, MAX_PTS - Math.max(0, Math.ceil((secs - FULL_SECS) / 5)));
// quizzes saved before speed scoring stored the number correct, so count those as 10 each
const total = a => a.pts ? (a.score || 0) : (a.score || 0) * MAX_PTS;
const outOf = a => a.n * MAX_PTS;
const $app = document.getElementById("app");
const $who = document.getElementById("who");
let store, meta, names = null;
const shardCache = new Map();

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const me = () => localStorage.getItem("quizgang:me");
const pics = q => q.img.length ? `<div class="pics">${q.img.map(f => `<img src="data/img/${f}" alt="" loading="eager">`).join("")}</div>` : "";
// only daily quizzes count (the older free-play quizzes are ignored)
const daily = a => a.mode === "daily";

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
const dayIds = d => sequence().slice(d * PER_QUIZ, d * PER_QUIZ + PER_QUIZ);
const untilNext = () => {
  const ms = DAY0 + (today() + 1) * DAY_MS - Date.now();
  const h = Math.floor(ms / 3600e3), m = Math.floor(ms % 3600e3 / 60e3);
  return h ? `${h} h ${m} min` : `${m} min`;
};
async function shard(i) {
  if (!shardCache.has(i)) shardCache.set(i, fetch(`data/q/${i}.json?v=${meta.n}`).then(r => r.json()));
  return shardCache.get(i);
}
async function question(id) {
  const rows = await shard(Math.floor(id / meta.shard));
  const [q, a, alts, k, c, d, img] = rows[id % meta.shard];
  return { id, q, a, alts, k, c, d, img: img || [] };
}
const dayQuestions = d => Promise.all(dayIds(d).map(question));
const quizQuestions = at => dayQuestions(at.day);
async function loadNames() {
  if (!names) names = fetch(`data/names.json?v=${meta.n}`).then(r => r.json()).then(a => new Set(a)).catch(() => new Set());
  return names;
}

// ---------- screens ----------
function alertBox(msg) {
  const d = document.createElement("div"); d.className = "card no-t"; d.textContent = msg; $app.prepend(d);
}
function header() {
  const p = me();
  $who.innerHTML = p ? `Playing as <b>${esc(p)}</b> <button class="small secondary" id="sw">Switch</button>` : "";
  if (p) document.getElementById("sw").onclick = async () => { localStorage.removeItem("quizgang:me"); await store.auth.signOut(); pick(); };
}

function pick() {
  header();
  $app.innerHTML = `<h1>Who are you?</h1><div class="players">${PLAYERS.map(p => `<button data-p="${p}">${p}</button>`).join("")}</div>
    ${store.shared ? `<p class="muted center" style="font-size:14px;margin-top:16px">Each name is protected by a 4-digit PIN. The first time you pick your name, the PIN you type becomes yours.</p>` : ""}`;
  $app.querySelectorAll("[data-p]").forEach(b => b.onclick = () => store.shared ? pinScreen(b.dataset.p) : choose(b.dataset.p));
}
const choose = p => { localStorage.setItem("quizgang:me", p); home(); };

function pinScreen(p) {
  $app.innerHTML = `<div class="card center"><h1>${esc(p)}</h1>
    <p class="muted">Enter your 4-digit PIN.<br>First time here? The PIN you type now becomes your PIN, so remember it.</p>
    <form id="f" autocomplete="off"><input type="password" id="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="••••" style="text-align:center;letter-spacing:12px;font-size:28px;max-width:200px">
    <div class="row" style="justify-content:center;margin-top:14px"><button type="button" class="secondary" id="back">Back</button><button type="submit" id="ok">Continue</button></div>
    <p id="msg" class="no-t" style="min-height:1.4em;margin:12px 0 0"></p></form></div>`;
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
        $app.innerHTML = `<div class="card center"><h1>PIN saved</h1><p>${esc(p)} is now yours. Use the same PIN next time you sign in on a new phone or browser.</p><button id="go2">Continue</button></div>`;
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

function stats(attempts) {
  const by = Object.fromEntries(PLAYERS.map(p => [p, { p, n: 0, sum: 0, best: 0 }]));
  for (const a of attempts) {
    if (!by[a.player] || a.cur < 0) continue;
    const s = by[a.player];
    s.n++; s.sum += total(a); s.best = Math.max(s.best, total(a));
  }
  return Object.values(by).map(s => ({ ...s, avg: s.n ? s.sum / s.n : 0 }))
    .sort((x, y) => (y.n > 0) - (x.n > 0) || y.avg - x.avg || y.n - x.n);
}

async function home() {
  header();
  const p = me();
  if (!p) return pick();
  $app.innerHTML = `<p class="muted center">Loading…</p>`;
  let attempts;
  try { attempts = (await store.attempts()).filter(daily); }
  catch (e) {
    $app.innerHTML = `<div class="card"><p class="no-t">Can't reach the scoreboard (${esc(e.code || e.message)}).</p><p class="muted">If this says permission-denied, the Firebase security rules haven't been published yet.</p><button id="retry">Try again</button></div>`;
    document.getElementById("retry").onclick = home;
    return;
  }
  const d = today();
  const byDay = new Map();
  for (const a of attempts) { if (!byDay.has(a.day)) byDay.set(a.day, []); byDay.get(a.day).push(a); }
  const mineToday = (byDay.get(d) || []).find(a => a.player === p);
  const haveSet = dayIds(d).length === PER_QUIZ;
  // today's unfinished quizzes are still being played, so they don't count yet
  const rows = stats(attempts.filter(a => a.done || a.day < d));
  const scoreLine = list => list.filter(a => a.cur >= 0).sort((x, y) => total(y) - total(x))
    .map(a => `${esc(a.player)} <b>${total(a)}</b>${a.done ? "" : "*"}`).join(" · ");
  let action;
  if (!haveSet) action = `<p class="no-t">No questions left for today. More are on the way!</p>`;
  else if (!mineToday) action = `<button id="go">Start today's quiz</button>`;
  else if (!mineToday.done) action = `<button id="resume">Continue today's quiz</button>`;
  else action = `<div class="big">${total(mineToday)} / ${outOf(mineToday)}</div><button class="secondary" id="mine">Review today's answers</button>`;
  const past = [];
  for (let k = d - 1; k >= 0 && past.length < 60; k--) past.push(k);
  $app.innerHTML = `
    <div class="card center">
      <div class="muted">Today's quiz · ${dayDate(d)}</div>
      <h1>${mineToday && mineToday.done ? `Done for today, ${esc(p)}!` : `Ready, ${esc(p)}?`}</h1>
      ${action}
      <p class="muted" style="font-size:14px;margin-top:14px">Everyone gets the same ${PER_QUIZ} questions, one try each · ${SECONDS} seconds per question · type your answer. A right answer in the first 30 seconds scores 10 points, then 1 less for every 5 seconds after. Small spelling mistakes are fine, and a surname is enough for people.<br>Next set in <b>${untilNext()}</b> (9:00 AM).</p>
      ${store.shared ? "" : `<p class="no-t" style="font-size:13px">Test mode: scores are saved on this device only.</p>`}
    </div>
    <div class="card"><b>Today's scores</b><br><span class="muted">${scoreLine(byDay.get(d) || []) || "Nobody has played yet."}</span></div>
    <h2>🏆 Leaderboard</h2>
    <div class="card"><table>
      <tr><th>#</th><th>Player</th><th class="num">Days</th><th class="num">Average</th><th class="num">Best</th></tr>
      ${rows.map((r, i) => `<tr class="${r.p === p ? "me" : ""}"><td>${r.n ? i + 1 : "–"}</td><td>${esc(r.p)}</td><td class="num">${r.n}</td><td class="num">${r.n ? r.avg.toFixed(2) : "–"}</td><td class="num">${r.n ? r.best : "–"}</td></tr>`).join("")}
    </table><p class="muted" style="font-size:13px;margin:8px 0 0">Ranked by average points out of ${PER_QUIZ * MAX_PTS}. Missed days don't count against you.</p></div>
    <h2>Past days</h2>
    ${past.length ? past.map(k => {
      const list = byDay.get(k) || [], mine = list.find(a => a.player === p);
      return `<div class="card row"><div class="grow">${dayDate(k)}<br><span class="muted" style="font-size:14px">${mine ? `You: <b>${total(mine)}/${outOf(mine)}</b>` : "You didn't play"}${list.length ? " · " + scoreLine(list.filter(a => a !== mine)) : ""}</span></div><button class="small secondary" data-day="${k}">Review</button></div>`;
    }).join("") : `<p class="muted">The first set is today. Past sets show up here from tomorrow, with their answers, even if you missed them.</p>`}
  `;
  const go = document.getElementById("go"), re = document.getElementById("resume"), mn = document.getElementById("mine");
  if (go) go.onclick = async () => {
    go.disabled = true;
    try { play(await store.startDaily(p, d, PER_QUIZ, { bank: meta.bank })); }
    catch (e) { go.disabled = false; alertBox(`Couldn't start the quiz (${e.code || e.message}). Check your connection and try again.`); }
  };
  if (re) re.onclick = () => play(mineToday);
  if (mn) mn.onclick = () => review(mineToday);
  $app.querySelectorAll("[data-day]").forEach(b => b.onclick = () => {
    const k = +b.dataset.day, list = byDay.get(k) || [];
    const mine = list.find(a => a.player === p);
    mine && mine.cur >= 0 ? review(mine, null, list) : reviewDay(k, list);
  });
}

async function play(at) {
  $app.innerHTML = `<p class="muted center">Loading questions…</p>`;
  const [qs, nm] = await Promise.all([quizQuestions(at), loadNames()]);
  const given = [...at.given], ok = [...at.ok];
  let i = at.cur;
  // a question that was on screen when the page was closed counts as unanswered
  const pts = at.pts ? [...at.pts] : at.ok.map(x => x ? MAX_PTS : 0), secs = at.secs ? [...at.secs] : Array(at.n).fill(null);
  if (i >= 0 && given[i] === null) { given[i] = ""; ok[i] = false; pts[i] = 0; }
  i = i + 1;
  const score = () => pts.reduce((s, x) => s + x, 0);

  const next = async () => {
    if (i >= at.n) {
      await store.update(at.id, { given, ok, pts, secs, score: score(), done: true, cur: at.n - 1 });
      return review({ ...at, given, ok, pts, secs, score: score(), done: true }, qs);
    }
    const q = qs[i];
    await store.update(at.id, { cur: i, given, ok, pts, secs, score: score() });
    const end = Date.now() + SECONDS * 1000;
    $app.innerHTML = `
      <div class="row"><span class="muted grow">Question ${i + 1} of ${at.n}</span><span class="secs" id="secs">${SECONDS}</span></div>
      <div class="timer" id="tm"><div style="width:100%"></div></div>
      <div class="q">${esc(q.q)}</div>${pics(q)}
      <form id="f" autocomplete="off"><input type="text" id="ans" placeholder="Type your answer" autocapitalize="off" autocorrect="off" spellcheck="false">
      <div class="row" style="margin-top:12px"><span class="grow"><span class="tag">${q.c}</span></span><button class="secondary" type="button" id="skip">Skip</button><button type="submit">Submit</button></div></form>`;
    const $ans = document.getElementById("ans");
    $ans.focus();
    let doneQ = false;
    const submit = async () => {
      if (doneQ) return; doneQ = true; clearInterval(tick);
      given[i] = $ans.value.trim();
      ok[i] = check(given[i], q, nm);
      secs[i] = Math.min(SECONDS, Math.round((Date.now() - (end - SECONDS * 1000)) / 100) / 10);
      pts[i] = ok[i] ? pointsFor(secs[i]) : 0;
      i++;
      next();
    };
    const tick = setInterval(() => {
      const left = Math.max(0, end - Date.now());
      const s = Math.ceil(left / 1000);
      document.getElementById("secs").textContent = s;
      const tm = document.getElementById("tm");
      tm.firstChild.style.width = (left / (SECONDS * 10)) + "%";
      tm.classList.toggle("low", s <= 10);
      if (left <= 0) submit();
    }, 250);
    document.getElementById("f").onsubmit = e => { e.preventDefault(); submit(); };
    document.getElementById("skip").onclick = () => { $ans.value = ""; submit(); };
  };
  next();
}

const othersLine = (list, skip) => {
  const s = (list || []).filter(a => a !== skip && a.cur >= 0).sort((x, y) => total(y) - total(x))
    .map(a => `${esc(a.player)} ${total(a)}`).join(" · ");
  return s ? `<p class="muted" style="font-size:14px;margin:10px 0 0">${s}</p>` : "";
};
const qCard = (q, k, body, cls = "") => `<div class="card rev ${cls}">
  <div class="muted" style="font-size:13px">${k + 1}. <span class="tag">${q.c}</span></div>
  <div style="font-weight:600;margin-top:4px">${esc(q.q)}</div>${pics(q)}${body}</div>`;

async function review(at, qs, list) {
  header();
  if (!at) return home();
  $app.innerHTML = `<p class="muted center">Loading…</p>`;
  qs = qs || await quizQuestions(at);
  $app.innerHTML = `
    <div class="card center"><div class="muted">${dayDate(at.day)} · ${esc(at.player)} scored</div><div class="big">${total(at)} / ${outOf(at)}</div>
    ${othersLine(list, at)}<button id="back" style="margin-top:12px">Back to leaderboard</button></div>
    ${qs.map((q, k) => {
      const g = at.given[k];
      return qCard(q, k, `<div class="given">${at.ok[k] ? "✅" : "❌"} Your answer: <b>${g ? esc(g) : "<span class='muted'>(no answer)</span>"}</b>${at.pts ? ` <span class="muted">· ${at.pts[k]} pts${at.secs && at.secs[k] != null && g ? ` in ${at.secs[k]} s` : ""}</span>` : ""}</div>
        <div>Correct answer: <b class="ok-t">${esc(q.a)}</b></div>`, at.ok[k] ? "ok" : "no");
    }).join("")}
    <div class="center"><button id="back2">Back to leaderboard</button></div>`;
  document.getElementById("back").onclick = home;
  document.getElementById("back2").onclick = home;
}

// answers for a finished day that this player didn't play
async function reviewDay(d, list) {
  header();
  if (d >= today()) return home();
  $app.innerHTML = `<p class="muted center">Loading…</p>`;
  const qs = await dayQuestions(d);
  $app.innerHTML = `
    <div class="card center"><div class="muted">${dayDate(d)}</div><h1 style="margin-bottom:4px">Answers</h1>
    <div class="muted">You didn't play this set.</div>${othersLine(list)}
    <button id="back" style="margin-top:12px">Back to leaderboard</button></div>
    ${qs.map((q, k) => qCard(q, k, `<div class="given">Answer: <b class="ok-t">${esc(q.a)}</b></div>`)).join("")}
    <div class="center"><button id="back2">Back to leaderboard</button></div>`;
  document.getElementById("back").onclick = home;
  document.getElementById("back2").onclick = home;
}

(async function main() {
  try {
    [store, meta] = await Promise.all([openStore(), fetch("data/meta.json", { cache: "no-cache" }).then(r => r.json())]);
  } catch (e) {
    $app.innerHTML = `<div class="card no-t">Could not load the quiz: ${esc(e.message)}</div>`;
    return;
  }
  // with Firebase, the signed-in account decides who you are (a saved name alone isn't enough)
  if (store.shared) {
    const who = await store.auth.ready();
    const p = who && PLAYERS.find(x => x.toLowerCase() === who);
    if (p) localStorage.setItem("quizgang:me", p); else localStorage.removeItem("quizgang:me");
  }
  me() ? home() : pick();
})();
