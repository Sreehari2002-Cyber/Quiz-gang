# Quiz Gang

A history & geography quiz for six friends: 10 typed-answer questions per quiz, 40 seconds each,
no repeats per player, review after each quiz, and a shared leaderboard ranked by average score.

- `index.html`, `app.js`, `grade.js`, `store.js`, `style.css` — the static site (GitHub Pages).
- `config.js` — Firebase web config (public by design; protection comes from `firestore.rules`).
- `data/` — 52,519 questions in shards of 500, plus `names.json` (look-alike answer guard).
- `tools/` — scripts that build the bank from Wikidata (`gen/`) and the hand-written questions (`hand/`).
