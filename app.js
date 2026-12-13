import { openStore } from "./store.js";
import { check } from "./grade.js";

const PLAYERS = ["Vahid", "Jameer", "Akhil", "Ameen", "Nadeem", "Sreehari"];
const PER_QUIZ = 10;
const SECONDS = 40;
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
  if (p) document.getElementById("sw").onclick = () => { localStorage.removeItem("quizgang:me"); pick(); };
}

function pick() {
  header();
  $app.innerHTML = `<h1>Who are you?</h1><div class="players">${PLAYERS.map(p => `<button data-p="${p}">${p}</button>`).join("")}</div>`;
  $app.querySelectorAll("[data-p]").forEach(b => b.onclick = () => { localStorage.setItem("quizgang:me", b.dataset.p); home(); });
}

function stats(attempts) {
  const by = Object.fromEntries(PLAYERS.map(p => [p, { p, n: 0, sum: 0, best: 0 }]));
  for (const a of attempts) {
    if (!by[a.player] || a.cur < 0) continue;
    const s = by[a.player];
    s.n++; s.sum += a.score || 0; s.best = Math.max(s.best, a.score || 0);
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
  const scoreLine = list => list.filter(a => a.cur >= 0).sort((x, y) => y.score - x.score)
    .map(a => `${esc(a.player)} <b>${a.score}</b>${a.done ? "" : "*"}`).join(" · ");
  let action;
  if (!haveSet) action = `<p class="no-t">No questions left for today. More are on the way!</p>`;
  else if (!mineToday) action = `<button id="go">Start today's quiz</button>`;
  else if (!mineToday.done) action = `<button id="resume">Continue today's quiz</button>`;
  else action = `<div class="big">${mineToday.score} / ${mineToday.n}</div><button class="secondary" id="mine">Review today's answers</button>`;
  const past = [];
  for (let k = d - 1; k >= 0 && past.length < 60; k--) past.push(k);
  $app.innerHTML = `
    <div class="card center">
      <div class="muted">Today's quiz · ${dayDate(d)}</div>
      <h1>${mineToday && mineToday.done ? `Done for today, ${esc(p)}!` : `Ready, ${esc(p)}?`}</h1>
      ${action}
      <p class="muted" style="font-size:14px;margin-top:14px">Everyone gets the same ${PER_QUIZ} questions, one try each · ${SECONDS} seconds per question · type your answer. Small spelling mistakes are fine, and a surname is enough for people.<br>Next set in <b>${untilNext()}</b> (9:00 AM).</p>
      ${store.shared ? "" : `<p class="no-t" style="font-size:13px">Test mode: scores are saved on this device only.</p>`}
    </div>
    <div class="card"><b>Today's scores</b><br><span class="muted">${scoreLine(byDay.get(d) || []) || "Nobody has played yet."}</span></div>
    <h2>🏆 Leaderboard</h2>
    <div class="card"><table>
      <tr><th>#</th><th>Player</th><th class="num">Days</th><th class="num">Average</th><th class="num">Best</th></tr>
      ${rows.map((r, i) => `<tr class="${r.p === p ? "me" : ""}"><td>${r.n ? i + 1 : "–"}</td><td>${esc(r.p)}</td><td class="num">${r.n}</td><td class="num">${r.n ? r.avg.toFixed(2) : "–"}</td><td class="num">${r.n ? r.best : "–"}</td></tr>`).join("")}
    </table><p class="muted" style="font-size:13px;margin:8px 0 0">Ranked by average score out of ${PER_QUIZ}. Missed days don't count against you.</p></div>
    <h2>Past days</h2>
    ${past.length ? past.map(k => {
      const list = byDay.get(k) || [], mine = list.find(a => a.player === p);
      return `<div class="card row"><div class="grow">${dayDate(k)}<br><span class="muted" style="font-size:14px">${mine ? `You: <b>${mine.score}/${mine.n}</b>` : "You didn't play"}${list.length ? " · " + scoreLine(list.filter(a => a !== mine)) : ""}</span></div><button class="small secondary" data-day="${k}">Review</button></div>`;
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
  if (i >= 0 && given[i] === null) { given[i] = ""; ok[i] = false; }
  i = i + 1;
  const score = () => ok.filter(Boolean).length;

  const next = async () => {
    if (i >= at.n) {
      await store.update(at.id, { given, ok, score: score(), done: true, cur: at.n - 1 });
      return review({ ...at, given, ok, score: score(), done: true }, qs);
    }
    const q = qs[i];
    await store.update(at.id, { cur: i, given, ok, score: score() });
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
  const s = (list || []).filter(a => a !== skip && a.cur >= 0).sort((x, y) => y.score - x.score)
    .map(a => `${esc(a.player)} ${a.score}`).join(" · ");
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
    <div class="card center"><div class="muted">${dayDate(at.day)} · ${esc(at.player)} scored</div><div class="big">${at.score} / ${at.n}</div>
    ${othersLine(list, at)}<button id="back" style="margin-top:12px">Back to leaderboard</button></div>
    ${qs.map((q, k) => {
      const g = at.given[k];
      return qCard(q, k, `<div class="given">${at.ok[k] ? "✅" : "❌"} Your answer: <b>${g ? esc(g) : "<span class='muted'>(no answer)</span>"}</b></div>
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
  me() ? home() : pick();
})();
