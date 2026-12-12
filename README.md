# Quiz Gang

A history & geography quiz for six friends: 10 typed-answer questions per quiz, 40 seconds each,
no repeats per player, review after each quiz, and a shared leaderboard ranked by average score.

- `index.html`, `app.js`, `grade.js`, `store.js`, `style.css` — the static site (GitHub Pages).
- `config.js` — Firebase web config (public by design; protection comes from `firestore.rules`).
- `data/` — history & geography questions taken from our Anki quiz decks and rewritten short, in shards of 500;
  `img/` holds the question pictures (WebP, max 800 px); `names.json` is the look-alike answer guard.
  New questions are added as extra chunks in `meta.json`, so nobody's order changes and nothing repeats.
- `tools/build_bank.py` — builds `data/` from the rewritten question files.
