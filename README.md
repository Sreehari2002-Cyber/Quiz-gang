# Quiz Gang

A history & geography quiz for six friends. Every day at 9:00 AM India time a new set of 10 questions
unlocks, the same for everyone, with one try each (typed answers, 40 seconds per question). Past sets can be
reviewed with their answers whether you played them or not, and the leaderboard ranks by average score.

- `index.html`, `app.js`, `grade.js`, `store.js`, `style.css` — the static site (GitHub Pages).
- `config.js` — Firebase web config (public by design; protection comes from `firestore.rules`).
- `data/` — history & geography questions taken from our Anki quiz decks and rewritten short, in shards of 500;
  `img/` holds the question pictures (WebP, max 800 px); `names.json` is the look-alike answer guard.
  New questions are added as extra chunks in `meta.json`, so earlier days never change and nothing repeats.
- `tools/build_bank.py` — builds `data/` from the rewritten question files.
