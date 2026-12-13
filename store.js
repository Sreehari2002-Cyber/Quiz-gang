// Storage: Firebase Firestore when configured, otherwise this browser only (for testing).
const cfg = window.QUIZ_CONFIG || {};

function localStore() {
  const K = "quizgang:";
  const get = (k, d) => JSON.parse(localStorage.getItem(K + k) || JSON.stringify(d));
  const put = (k, v) => localStorage.setItem(K + k, JSON.stringify(v));
  return {
    shared: false,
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
      const id = `daily-${day}-${player}`;
      const all = get("attempts", []);
      const old = all.find(a => a.id === id);
      if (old) return old;
      const at = { ...extra, id, mode: "daily", day, player, start: day * n, n, given: Array(n).fill(null), ok: Array(n).fill(false), score: 0, cur: -1, done: false, ts: Date.now() };
      all.push(at); put("attempts", all);
      return at;
    },
    async update(id, patch) {
      const all = get("attempts", []);
      const at = all.find(a => a.id === id);
      Object.assign(at, patch); put("attempts", all);
    },
    async attempts() { return get("attempts", []); },
    async attempt(id) { return get("attempts", []).find(a => a.id === id) || null; },
  };
}

async function fireStore() {
  const V = "11.0.2";
  const app = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
  const fs = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
  const db = fs.getFirestore(app.initializeApp(cfg.firebase));
  return {
    shared: true,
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
      const ref = fs.doc(db, "attempts", `daily-${day}-${player}`);
      const snap = await fs.getDoc(ref);
      if (snap.exists()) return { id: snap.id, ...snap.data() };
      const at = { ...extra, mode: "daily", day, player, start: day * n, n, given: Array(n).fill(null), ok: Array(n).fill(false), score: 0, cur: -1, done: false, ts: Date.now() };
      await fs.setDoc(ref, at);
      return { id: ref.id, ...at };
    },
    async update(id, patch) { await fs.updateDoc(fs.doc(db, "attempts", id), patch); },
    async attempts() {
      const qs = await fs.getDocs(fs.collection(db, "attempts"));
      return qs.docs.map(d => ({ id: d.id, ...d.data() }));
    },
    async attempt(id) {
      const s = await fs.getDoc(fs.doc(db, "attempts", id));
      return s.exists() ? { id: s.id, ...s.data() } : null;
    },
  };
}

export async function openStore() {
  if (cfg.firebase && cfg.firebase.projectId) return fireStore();
  return localStore();
}
