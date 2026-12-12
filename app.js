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
// only quizzes played on the current question bank count
const current = a => a.bank === meta.bank;

// ---------- question bank ----------
function rng(seed) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Each player gets their own shuffled order of the bank. New questions are added as extra
// "chunks" at the end, so earlier positions never change and nobody ever sees a repeat.
const seqCache = {};
function sequence(player) {
  if (seqCache[player]) return seqCache[player];
  const out = [];
  meta.chunks.forEach((c, ci) => {
    const r = rng(player + ":" + ci + ":" + meta.seed);
    const p = c.slice();
    for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    out.push(...p);
  });
  return (seqCache[player] = out);
}
const quizIds = (player, start) => sequence(player).slice(start, start + PER_QUIZ);
const quizzesLeft = (player, seen) => Math.max(0, Math.floor((sequence(player).length - seen) / PER_QUIZ));
async function shard(i) {
  if (!shardCache.has(i)) shardCache.set(i, fetch(`data/q/${i}.json?v=${meta.n}`).then(r => r.json()));
  return shardCache.get(i);
}
async function question(id) {
  const rows = await shard(Math.floor(id / meta.shard));
  const [q, a, alts, k, c, d, img] = rows[id % meta.shard];
  return { id, q, a, alts, k, c, d, img: img || [] };
}
async function quizQuestions(at) {
  const ids = quizIds(at.player, at.start);
  return Promise.all(ids.map(question));
}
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
  try { attempts = await store.attempts(); }
  catch (e) {
    $app.innerHTML = `<div class="card"><p class="no-t">Can't reach the scoreboard (${esc(e.code || e.message)}).</p><p class="muted">If this says permission-denied, the Firebase security rules haven't been published yet.</p><button id="retry">Try again</button></div>`;
    document.getElementById("retry").onclick = home;
    return;
  }
  const seen = attempts.filter(a => a.player === p).reduce((m, a) => Math.max(m, a.start + a.n), 0);
  attempts = attempts.filter(current);
  const open = attempts.find(a => a.player === p && !a.done && a.cur >= 0 && Date.now() - a.ts < 6 * 3600e3);
  const rows = stats(attempts);
  const mine = attempts.filter(a => a.player === p && a.cur >= 0).sort((a, b) => b.ts - a.ts);
  const left = quizzesLeft(p, seen);
  $app.innerHTML = `
    <div class="card center">
      <h1>Ready, ${esc(p)}?</h1>
      <p class="muted">${PER_QUIZ} questions · ${SECONDS} seconds each · type your answer.<br>Small spelling mistakes are fine, and a surname is enough for people. Questions come from your Anki quiz decks.</p>
      ${open ? `<button id="resume">Continue your unfinished quiz</button>` : left ? `<button id="go">Start a quiz</button>` : `<p class="no-t">You've played every question so far. More are on the way!</p>`}
      <p class="muted" style="font-size:13px;margin-top:12px">${meta.n.toLocaleString()} questions in the bank · ${left.toLocaleString()} fresh quizzes left for you</p>
      ${store.shared ? "" : `<p class="no-t" style="font-size:13px">Test mode: scores are saved on this device only.</p>`}
    </div>
    <h2>🏆 Leaderboard</h2>
    <div class="card"><table>
      <tr><th>#</th><th>Player</th><th class="num">Quizzes</th><th class="num">Average</th><th class="num">Best</th></tr>
      ${rows.map((r, i) => `<tr class="${r.p === p ? "me" : ""}"><td>${r.n ? i + 1 : "–"}</td><td>${esc(r.p)}</td><td class="num">${r.n}</td><td class="num">${r.n ? r.avg.toFixed(2) : "–"}</td><td class="num">${r.n ? r.best : "–"}</td></tr>`).join("")}
    </table><p class="muted" style="font-size:13px;margin:8px 0 0">Ranked by average score out of ${PER_QUIZ}.</p></div>
    <h2>Your past quizzes</h2>
    ${mine.length ? mine.slice(0, 30).map(a => `<div class="card row"><div class="grow">${new Date(a.ts).toLocaleString()}<br><span class="muted">${a.score}/${a.n}${a.done ? "" : " (not finished)"}</span></div><button class="small secondary" data-r="${a.id}">Review</button></div>`).join("") : `<p class="muted">None yet.</p>`}
  `;
  const go = document.getElementById("go"), re = document.getElementById("resume");
  if (go) go.onclick = async () => {
    go.disabled = true;
    try { play(await store.startQuiz(p, PER_QUIZ, { bank: meta.bank })); }
    catch (e) { go.disabled = false; alertBox(`Couldn't start the quiz (${e.code || e.message}). Check your connection and try again.`); }
  };
  if (re) re.onclick = () => play(open);
  $app.querySelectorAll("[data-r]").forEach(b => b.onclick = async () => review(await store.attempt(b.dataset.r)));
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

async function review(at, qs) {
  header();
  if (!at) return home();
  $app.innerHTML = `<p class="muted center">Loading…</p>`;
  qs = qs || await quizQuestions(at);
  $app.innerHTML = `
    <div class="card center"><div class="muted">${esc(at.player)} scored</div><div class="big">${at.score} / ${at.n}</div>
    <button id="back">Back to leaderboard</button></div>
    ${qs.map((q, k) => {
      const g = at.given[k];
      return `<div class="card rev ${at.ok[k] ? "ok" : "no"}">
        <div class="muted" style="font-size:13px">${k + 1}. <span class="tag">${q.c}</span></div>
        <div style="font-weight:600;margin-top:4px">${esc(q.q)}</div>${pics(q)}
        <div class="given">${at.ok[k] ? "✅" : "❌"} Your answer: <b>${g ? esc(g) : "<span class='muted'>(no answer)</span>"}</b></div>
        <div>Correct answer: <b class="ok-t">${esc(q.a)}</b></div></div>`;
    }).join("")}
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
