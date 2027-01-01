# Magellan

A history & geography quiz for six friends. Every day at 9:00 AM India time a new set of 10 questions
unlocks, the same for everyone, with one try each (typed answers, 10 minutes for the whole set). Past sets can be
reviewed with their answers whether you played them or not. Points: 10 for every
right answer, however long it took (sets before 27 Dec 2026 had 60 seconds a question and points for speed).

- **Timing**: every quiz has one clock for the whole quiz, 1 minute per question, and 10 points per right answer
  (Paisa Vasooli from 3 Jan 2027, hosted quizzes from 28 Dec 2026; earlier ones had points for speed).
- **Paisa Vasooli**: the Sunday special, with the gang's own questions (`data/special/`). Opens Sunday 9:00 AM,
  closes Monday 10:00 PM, and has its own leaderboard.
- **Leaderboards** rank by total points. **D** (distinctive answers) counts questions only one player got right.
- **Practice**: a player who missed a quiz can still play it after it closes, with no clock. The attempt stays in their browser
  and never reaches Firestore, so it can't affect a score or leaderboard.
- **Reminders**: a phone or computer notification two hours before a quiz closes, to players who turned them on and haven't
  played it. Sent by `tools/reminders/Code.gs`, which runs every 5 minutes in Google Apps Script (setup steps at its top).
- **Appeals**: a wrong answer can be appealed from the review; the Moderator accepts or rejects it, or the host on a hosted quiz.
- **Flashcards**: every missed question becomes a card, reviewed Anki-style (Again / Hard / Good / Easy, new day at 4:00 AM).
- Text is set in Calibri (Carlito, its free metric-compatible twin, where Calibri isn't installed).

- `index.html`, `app.js`, `grade.js`, `store.js`, `style.css` — the static site (GitHub Pages).
- `art/` — a poster for each day's topic, the sign-in globe and a cover per game, all drawn by `tools/design/build_art.py`.
- `config.js` — Firebase web config (public by design; protection comes from `firestore.rules`).
- `data/` — history & geography questions taken from our Anki quiz decks and rewritten short, in shards of 500;
  `img/` holds the question pictures (WebP, max 800 px); `names.json` is the look-alike answer guard.
  New questions are added as extra chunks in `meta.json`, so earlier days never change and nothing repeats.
- `tools/build_bank.py` — builds `data/` from the rewritten question files.
