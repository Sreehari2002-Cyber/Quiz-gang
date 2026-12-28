// Storage: Firebase Firestore when configured, otherwise this browser only (for testing).
const cfg = window.QUIZ_CONFIG || {};

const claimId = c => `${c.attempt}-${c.k}-own${c.box == null ? "" : c.box}`;

function localStore() {
  const K = "quizgang:";
  const get = (k, d) => JSON.parse(localStorage.getItem(K + k) || JSON.stringify(d));
  const put = (k, v) => localStorage.setItem(K + k, JSON.stringify(v));
  return {
    shared: false,
    auth: { async ready() { return null; }, async signIn() { return "ok"; }, async signOut() {} },
    async startQuiz(player, n, extra = {}) {
      const p = get("p:" + player, { next: 0 });
      const start = p.next;
      p.next += n;
      put("p:" + player, p);
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const at = { ...extra, id, player, start, n, given: Array(n).fill(null), ok: Array(n).fill(false), score: 0, cur: -1, done: false, ts: Date.now() };
      const all = get("attempts", []);
      all.push(at); put("attempts", all);
      return at;
    },
    async startDaily(player, day, n, extra = {}) {
      const id = `set-${extra.set}-${player}`;
      const all = get("attempts", []);
      const old = all.find(a => a.id === id);
      if (old) return old;
      const at = { ...extra, id, mode: "daily", day, player, start: extra.start ?? extra.set * n, n, given: Array(n).fill(null), ok: Array(n).fill(false), pts: Array(n).fill(0), secs: Array(n).fill(null), score: 0, cur: -1, done: false, ts: Date.now(), ...extra };
      all.push(at); put("attempts", all);
      return at;
    },
    async startSpecial(player, week, day, n) {
      const id = `pv-${week}-${player}`;
      const all = get("attempts", []);
      const old = all.find(a => a.id === id);
      if (old) return old;
      const at = { id, mode: "special", week, day, player, start: 0, n, given: Array(n).fill(null), ok: Array(n).fill(false), pts: Array(n).fill(0), secs: Array(n).fill(null), score: 0, cur: -1, done: false, ts: Date.now() };
      all.push(at); put("attempts", all);
      return at;
    },
    async update(id, patch) {
      const all = get("attempts", []);
      const at = all.find(a => a.id === id);
      Object.assign(at, patch); put("attempts", all);
    },
    // hosted quizzes: questions in hosted/{id}, answers in hostedKeys/{id} (readable once it closes)
    async hostedList() { return get("hosted", []); },
    async hostedKeys(id) { const k = get("hostedKeys", {})[id]; return k || null; },
    async createHosted(quiz, keys) {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const all = get("hosted", []); all.push({ ...quiz, id }); put("hosted", all);
      const ks = get("hostedKeys", {}); ks[id] = { host: quiz.host, keys }; put("hostedKeys", ks);
      return id;
    },
    async deleteHosted(id) { put("hosted", get("hosted", []).filter(q => q.id !== id)); },
    async startHosted(player, hid, n, extra = {}) {
      const id = `h-${hid}-${player}`;
      const all = get("attempts", []);
      const old = all.find(a => a.id === id);
      if (old) return old;
      const at = { id, mode: "hosted", hid, player, start: 0, n, given: Array(n).fill(null), ok: Array(n).fill(false), pts: Array(n).fill(0), secs: Array(n).fill(null), score: 0, cur: -1, done: false, ts: Date.now(), ...extra };
      all.push(at); put("attempts", all);
      return at;
    },
    // flashcard progress lives in this browser already in test mode
    async getCards(player) { return null; },
    async saveCards(player, st) {},
    async getPlay(player) { return get("play:" + player, null); },
    async savePlay(player, g) { put("play:" + player, g); },
    // closing-soon reminders (nothing sends them in test mode)
    async pushKey() { return localStorage.getItem(K + "pushkey"); },
    async savePush(id, rec) { const all = get("push", {}); all[id] = rec; put("push", all); },
    async dropPush(id) { const all = get("push", {}); delete all[id]; put("push", all); },
    async attempts() { return get("attempts", []); },
    async attempt(id) { return get("attempts", []).find(a => a.id === id) || null; },
    async appeals() { return get("appeals", []); },
    async appeal(ap) {
      const all = get("appeals", []), id = `${ap.attempt}-${ap.k}`;
      if (!all.find(x => x.id === id)) all.push({ ...ap, id, status: "open", ts: Date.now() });
      put("appeals", all);
    },
    async claim(c) {
      const all = get("appeals", []), x = { ...c, own: true, status: "open", ts: Date.now(), id: claimId(c) };
      if (!all.find(o => o.id === x.id)) all.push(x);
      put("appeals", all);
      return x;
    },
    async rule(id, status, by) {
      const all = get("appeals", []), ap = all.find(x => x.id === id);
      Object.assign(ap, { status, by, decided: Date.now() }); put("appeals", all);
    },
    // the moderator marks any answer right or wrong directly (creates the ruling if there was no appeal)
    async judge(ap) {
      const all = get("appeals", []), id = `${ap.attempt}-${ap.k}`, old = all.find(x => x.id === id);
      if (old) Object.assign(old, ap, { decided: Date.now() }); else all.push({ ...ap, id, ts: Date.now(), decided: Date.now() });
      put("appeals", all);
    },
  };
}

async function fireStore() {
  const V = "11.0.2";
  const app = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
  const fs = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
  const fa = app.initializeApp(cfg.firebase);
  const db = fs.getFirestore(fa);
  const au = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
  const auth = au.getAuth(fa);
  // Each name is a Firebase account: <name>@quizgang.example.com, password built from a 4-digit PIN
  // (Firebase needs at least 6 characters). The first person to pick a name sets its PIN.
  const email = name => `${name.toLowerCase()}@quizgang.example.com`;
  const pass = pin => `qg-${pin}-pin`;
  const nameOf = u => u && u.email ? u.email.split("@")[0] : null;
  const OFF = ["auth/operation-not-allowed", "auth/configuration-not-found", "auth/admin-restricted-operation"];
  return {
    shared: true,
    auth: {
      // resolves with the signed-in player's name (lower case) or null
      ready: () => new Promise(res => { const un = au.onAuthStateChanged(auth, u => { un(); res(nameOf(u)); }); }),
      // returns "ok", "created", "wrong" or "off" (passwords not switched on in Firebase yet)
      async signIn(name, pin) {
        try { await au.signInWithEmailAndPassword(auth, email(name), pass(pin)); return "ok"; }
        catch (e) {
          if (OFF.includes(e.code)) return "off";
          if (!["auth/invalid-credential", "auth/user-not-found", "auth/wrong-password", "auth/invalid-login-credentials"].includes(e.code)) throw e;
        }
        try { await au.createUserWithEmailAndPassword(auth, email(name), pass(pin)); return "created"; }
        catch (e) {
          if (e.code === "auth/email-already-in-use") return "wrong";
          if (OFF.includes(e.code)) return "off";
          throw e;
        }
      },
      signOut: () => au.signOut(auth),
    },
    async startQuiz(player, n, extra = {}) {
      const pref = fs.doc(db, "players", player);
      const aref = fs.doc(fs.collection(db, "attempts"));
      return fs.runTransaction(db, async tx => {
        const snap = await tx.get(pref);
        const start = snap.exists() ? (snap.data().next || 0) : 0;
        tx.set(pref, { next: start + n }, { merge: true });
        const at = { ...extra, player, start, n, given: Array(n).fill(null), ok: Array(n).fill(false), score: 0, cur: -1, done: false, ts: Date.now() };
        tx.set(aref, at);
        return { id: aref.id, ...at };
      });
    },
    // one try per player per day: the document id is fixed, so a second start just returns the first
    async startDaily(player, day, n, extra = {}) {
      const ref = fs.doc(db, "attempts", `set-${extra.set}-${player}`);
      const snap = await fs.getDoc(ref);
      if (snap.exists()) return { id: snap.id, ...snap.data() };
      const at = { ...extra, mode: "daily", day, player, start: extra.start ?? extra.set * n, n, given: Array(n).fill(null), ok: Array(n).fill(false), pts: Array(n).fill(0), secs: Array(n).fill(null), score: 0, cur: -1, done: false, ts: Date.now(), ...extra };
      await fs.setDoc(ref, at);
      return { id: ref.id, ...at };
    },
    // Paisa Vasooli: one try per player per week, same fixed-id trick
    async startSpecial(player, week, day, n) {
      const ref = fs.doc(db, "attempts", `pv-${week}-${player}`);
      const snap = await fs.getDoc(ref);
      if (snap.exists()) return { id: snap.id, ...snap.data() };
      const at = { mode: "special", week, day, player, start: 0, n, given: Array(n).fill(null), ok: Array(n).fill(false), pts: Array(n).fill(0), secs: Array(n).fill(null), score: 0, cur: -1, done: false, ts: Date.now() };
      await fs.setDoc(ref, at);
      return { id: ref.id, ...at };
    },
    async hostedList() {
      const qs = await fs.getDocs(fs.collection(db, "hosted"));
      return qs.docs.map(d => ({ id: d.id, ...d.data() }));
    },
    // null until the quiz closes (the rules hide the answers), except for its host
    async hostedKeys(id) {
      try { const s = await fs.getDoc(fs.doc(db, "hostedKeys", id)); return s.exists() ? s.data() : null; }
      catch (e) { return null; }
    },
    async createHosted(quiz, keys) {
      const ref = fs.doc(fs.collection(db, "hosted"));
      await fs.setDoc(ref, quiz);
      await fs.setDoc(fs.doc(db, "hostedKeys", ref.id), { host: quiz.host, keys });
      return ref.id;
    },
    async deleteHosted(id) {
      await fs.deleteDoc(fs.doc(db, "hostedKeys", id)).catch(() => {});
      await fs.deleteDoc(fs.doc(db, "hosted", id));
    },
    async startHosted(player, hid, n, extra = {}) {
      const ref = fs.doc(db, "attempts", `h-${hid}-${player}`);
      const snap = await fs.getDoc(ref);
      if (snap.exists()) return { id: snap.id, ...snap.data() };
      const at = { mode: "hosted", hid, player, start: 0, n, given: Array(n).fill(null), ok: Array(n).fill(false), pts: Array(n).fill(0), secs: Array(n).fill(null), score: 0, cur: -1, done: false, ts: Date.now(), ...extra };
      await fs.setDoc(ref, at);
      return { id: ref.id, ...at };
    },
    async update(id, patch) { await fs.updateDoc(fs.doc(db, "attempts", id), patch); },
    // flashcard progress, one document per player (cards/{player}), so every device shows the same deck
    async getCards(player) {
      const s = await fs.getDoc(fs.doc(db, "cards", player));
      return s.exists() ? JSON.parse(s.data().st || "{}") : {};
    },
    async saveCards(player, st) { await fs.setDoc(fs.doc(db, "cards", player), { st: JSON.stringify(st), ts: Date.now() }); },
    // practice games: rounds played, right and best run per game, one document per player (play/{player})
    async getPlay(player) {
      const s = await fs.getDoc(fs.doc(db, "play", player));
      return s.exists() ? JSON.parse(s.data().g || "{}") : null;
    },
    async savePlay(player, g) { await fs.setDoc(fs.doc(db, "play", player), { g: JSON.stringify(g), ts: Date.now() }); },
    // closing-soon reminders: the public key browsers subscribe with (null until the reminder script is set up),
    // and one push/{id} record per browser that turned them on
    async pushKey() {
      const s = await fs.getDoc(fs.doc(db, "reminders", "key"));
      return s.exists() ? s.data().key : null;
    },
    async savePush(id, rec) { await fs.setDoc(fs.doc(db, "push", id), rec); },
    async dropPush(id) { await fs.deleteDoc(fs.doc(db, "push", id)); },
    async attempts() {
      const qs = await fs.getDocs(fs.collection(db, "attempts"));
      return qs.docs.map(d => ({ id: d.id, ...d.data() }));
    },
    async attempt(id) {
      const s = await fs.getDoc(fs.doc(db, "attempts", id));
      return s.exists() ? { id: s.id, ...s.data() } : null;
    },
    // appeals: "my answer should count". The Moderator decides, or the host for a hosted quiz.
    async appeals() {
      const qs = await fs.getDocs(fs.collection(db, "appeals"));
      return qs.docs.map(d => ({ id: d.id, ...d.data() }));
    },
    async appeal(ap) {
      await fs.setDoc(fs.doc(db, "appeals", `${ap.attempt}-${ap.k}`), { ...ap, status: "open", ts: Date.now() });
    },
    // "my answer is wrong": no decision needed, the site takes the points off as soon as this exists.
    // It has to say status "open", the only kind the rules let a player create; own: true is what sets it apart.
    async claim(c) {
      const id = claimId(c), x = { ...c, own: true, status: "open", ts: Date.now() };
      await fs.setDoc(fs.doc(db, "appeals", id), x);
      return { id, ...x };
    },
    async rule(id, status, by) {
      await fs.updateDoc(fs.doc(db, "appeals", id), { status, by, decided: Date.now() });
    },
    async judge(ap) {
      await fs.setDoc(fs.doc(db, "appeals", `${ap.attempt}-${ap.k}`), { ts: Date.now(), ...ap, decided: Date.now() }, { merge: true });
    },
  };
}

export async function openStore() {
  if (cfg.firebase && cfg.firebase.projectId) return fireStore();
  return localStore();
}
