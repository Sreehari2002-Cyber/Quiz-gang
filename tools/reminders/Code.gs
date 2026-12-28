/**
 * Magellan reminders: a notification two hours before each quiz closes, to every player who turned
 * reminders on and hasn't played it yet. Runs in Google Apps Script (script.google.com), every 5 minutes.
 *
 * To set up: publish firestore.rules, paste this whole file into a new Apps Script project, choose setUp
 * at the top and press Run. There is nothing to fill in and no secret in this file: setUp makes the
 * notification key and the "reminders" account's password, and keeps both in the project's Script Properties.
 *
 *   setUp      switch reminders on (safe to run again)
 *   sendTest   send a test notification to Sreehari's devices
 *   whoIsOn    list how many devices each player has reminders on for
 *   checkNow   what the timer runs every 5 minutes
 */
function setUp() {
  selfTest_();
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('PRIVATE_KEY')) props.setProperty('PRIVATE_KEY', b64_(randomKey_()));
  if (!props.getProperty('PASSWORD')) props.setProperty('PASSWORD', b64_(randomBytes_(32)));
  // the site offers reminders as soon as it can read this public key
  put_('reminders/key', { key: b64_(publicKey_(unb64_(props.getProperty('PRIVATE_KEY')))), ts: Date.now() });
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkNow').timeBased().everyMinutes(5).create();
  console.log('All set. Reminders are on, and the site now shows "Turn on reminders".');
}

function sendTest() {
  const devices = devices_().filter(d => d.player === 'Sreehari');
  if (!devices.length) { console.log('Sreehari has not turned reminders on yet. Do that on the site first.'); return; }
  devices.forEach(d => console.log('Push service answered ' + push_(d, { title: 'Magellan reminders work', body: 'This is a test. The real ones come two hours before a quiz closes.', tag: 'test', go: 'daily' }, 3600)));
}

function whoIsOn() {
  const devices = devices_();
  PLAYERS.forEach(p => console.log(p + ': ' + (devices.filter(d => d.player === p).length || 'no') + ' device(s)'));
}

function checkNow() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const props = PropertiesService.getScriptProperties(), now = Date.now();
    // quizzes already reminded about: { key: { close, retry: [devices the push service was too busy for] } }
    const sent = JSON.parse(props.getProperty('SENT') || '{}');
    Object.keys(sent).forEach(k => { if (sent[k].close < now) delete sent[k]; });
    const due = quizzes_(now).filter(q => now >= Math.max(q.open, q.close - BEFORE) && now < q.close - 5 * 60000
      && (!sent[q.key] || sent[q.key].retry.length));
    if (!due.length) return;
    const devices = devices_();
    due.forEach(q => {
      const played = attempts_(q), again = sent[q.key] && sent[q.key].retry;
      const to = devices.filter(d => q.players.includes(d.player) && !played.includes(d.player) && (!again || again.includes(d.id)));
      const retry = [];
      let ok = 0;
      to.forEach(d => {
        let code = 0;
        try { code = push_(d, message_(q, d.player, now), Math.floor((q.close - now) / 1000)); } catch (e) { console.warn(String(e)); }
        if (code >= 200 && code < 300) ok++;
        else if (code === 404 || code === 410) drop_('push/' + d.id);   // that browser no longer takes notifications
        else { console.warn('Push service answered ' + code + ' for ' + d.player); retry.push(d.id); }
      });
      sent[q.key] = { close: q.close, retry: retry };
      props.setProperty('SENT', JSON.stringify(sent));
      put_('reminders/last', { quiz: q.key, sent: ok, failed: retry.length, ts: now });
      console.log(q.key + ': ' + ok + ' sent, ' + retry.length + ' to try again');
    });
  } finally { lock.releaseLock(); }
}

// ---------- the quizzes (same dates and rules as app.js) ----------
const SITE = 'https://sreehari2002-cyber.github.io/Quiz-gang/';
const PROJECT = 'quiz-gang-5d950';
const API_KEY = 'AIzaSyDbIwPRxk7Df_J8El2lHyHQQ_nb-o0plag';   // public, as in config.js
const ACCOUNT = 'reminders@quizgang.example.com';
const PLAYERS = ['Vahid', 'Jameer', 'Akhil', 'Ameen', 'Nadeem', 'Sreehari'];
const SETTER = 'Sreehari';   // sets Paisa Vasooli, so never plays it
const HOUR = 3600000, DAY = 24 * HOUR, BEFORE = 2 * HOUR;
const DAY0 = Date.UTC(2026, 11, 13, 3, 30);   // Sunday 13 Dec 2026, 9:00 AM in India
const TOPICS = ['Entertainment', 'History & Geography', 'Art & Culture', 'Science & Social Sciences',
  'Business & Technology', 'Literature & Travel', 'Sports & Games'];   // Sunday ... Saturday

function quizzes_(now) {
  const d = Math.floor((now - DAY0) / DAY), out = [];
  out.push({ key: 'daily-' + d, kind: 'daily', day: d, open: DAY0 + d * DAY, close: DAY0 + (d + 1) * DAY, players: PLAYERS,
    name: 'Daily quiz', about: "Today's topic is " + TOPICS[d % 7] + '.', go: 'daily' });
  // Paisa Vasooli: Sunday 9:00 AM to Monday 10:00 PM
  const sun = d - d % 7, open = DAY0 + sun * DAY, close = open + 37 * HOUR, week = new Date(open).toISOString().slice(0, 10);
  if (now >= close - BEFORE && now < close) {
    const weeks = JSON.parse(fetch_(SITE + 'data/special/index.json?t=' + now, {})).weeks;
    if (weeks.some(w => w.week === week)) out.push({ key: 'pv-' + week, kind: 'special', day: sun, open: open, close: close,
      players: PLAYERS.filter(p => p !== SETTER), name: 'Paisa Vasooli', about: '', go: 'pv' });
  }
  query_('hosted', 'close', 'GREATER_THAN', now, ['title', 'host', 'open', 'close']).forEach(h => {
    if (h.open <= now) out.push({ key: 'h-' + h.id, kind: 'hosted', hid: h.id, open: h.open, close: h.close,
      players: PLAYERS.filter(p => p !== h.host), name: h.title, about: 'Hosted by ' + h.host + '.', go: 'host' });
  });
  return out;
}

// who has started (or finished) a quiz: there is one attempt each and its clock doesn't stop, so they need no reminder
function attempts_(q) {
  const list = q.kind === 'hosted' ? query_('attempts', 'hid', 'EQUAL', q.hid, ['player', 'cur', 'mode'])
    : query_('attempts', 'day', 'EQUAL', q.day, ['player', 'cur', 'mode']);
  return list.filter(a => a.mode === q.kind && a.cur >= 0).map(a => a.player);
}

function message_(q, player, now) {
  const min = Math.round((q.close - now) / 60000);
  const left = min >= 110 ? 'Two hours left' : min >= 60 ? 'About ' + (min >= 90 ? 'an hour and a half' : 'an hour') + ' left' : min + ' minutes left';
  return { title: q.name + ' closes at ' + Utilities.formatDate(new Date(q.close), 'Asia/Kolkata', 'h:mm a'),
    body: left + ', ' + player + '. ' + (q.about ? q.about + ' ' : '') + "You haven't played it yet.", tag: q.key, go: q.go };
}

// ---------- Firestore ----------
const DOCS = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';

function fetch_(url, options) {
  const r = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true }, options));
  if (r.getResponseCode() >= 300) {
    const text = r.getContentText();
    throw new Error(text.includes('PERMISSION_DENIED') ? 'Firestore said no. Publish the latest firestore.rules in the Firebase console, then run this again.'
      : 'HTTP ' + r.getResponseCode() + ' from ' + url.split('?')[0] + ': ' + text.slice(0, 300));
  }
  return r.getContentText();
}

let token = null;
function auth_() {
  if (token) return token;
  const go = what => UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:' + what + '?key=' + API_KEY, { method: 'post',
    contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify({ email: ACCOUNT, returnSecureToken: true,
      password: PropertiesService.getScriptProperties().getProperty('PASSWORD') }) });
  let r = go('signInWithPassword');
  if (r.getResponseCode() !== 200) r = go('signUp');   // the first run makes the account
  if (r.getResponseCode() !== 200) throw new Error('Could not sign in as ' + ACCOUNT + ': ' + r.getContentText().slice(0, 300)
    + ' If it says EMAIL_EXISTS, delete that user in Firebase > Authentication and run setUp again.');
  token = { Authorization: 'Bearer ' + JSON.parse(r.getContentText()).idToken };
  return token;
}

const plain_ = v => 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? v.doubleValue : 'stringValue' in v ? v.stringValue
  : 'booleanValue' in v ? v.booleanValue : null;
const value_ = v => typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) };
function record_(doc) {
  const o = { id: doc.name.split('/').pop() };
  Object.keys(doc.fields || {}).forEach(k => { o[k] = plain_(doc.fields[k]); });
  return o;
}
// only the named fields are read, because a hosted quiz also carries its pictures
function query_(collection, field, op, number, fields) {
  const q = { from: [{ collectionId: collection }], select: { fields: fields.map(f => ({ fieldPath: f })) } };
  if (field) q.where = { fieldFilter: { field: { fieldPath: field }, op: op, value: value_(number) } };
  const rows = JSON.parse(fetch_(DOCS + ':runQuery?key=' + API_KEY, { method: 'post', contentType: 'application/json',
    headers: collection === 'push' ? auth_() : {}, payload: JSON.stringify({ structuredQuery: q }) }));
  return rows.filter(r => r.document).map(r => record_(r.document));
}
const devices_ = () => query_('push', null, null, null, ['player', 'endpoint', 'p256dh', 'auth']);
function put_(path, data) {
  const fields = {};
  Object.keys(data).forEach(k => { fields[k] = value_(data[k]); });
  fetch_(DOCS + '/' + path, { method: 'patch', contentType: 'application/json', headers: auth_(), payload: JSON.stringify({ fields: fields }) });
}
function drop_(path) { fetch_(DOCS + '/' + path, { method: 'delete', headers: auth_() }); }

// ---------- Web Push: RFC 8291 encryption and RFC 8292 (VAPID) signing ----------
// Apps Script has no elliptic curves or AES, so the few pieces needed are written out here.
function push_(device, message, ttl) {
  const priv = unb64_(PropertiesService.getScriptProperties().getProperty('PRIVATE_KEY'));
  const origin = device.endpoint.match(/^https:\/\/[^\/]+/)[0];
  const jwt = b64_(utf8_('{"typ":"JWT","alg":"ES256"}')) + '.' + b64_(utf8_(JSON.stringify({ aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SITE })));
  const r = UrlFetchApp.fetch(device.endpoint, { method: 'post', muteHttpExceptions: true, contentType: 'application/octet-stream',
    headers: { TTL: String(Math.max(60, ttl)), Urgency: 'high', 'Content-Encoding': 'aes128gcm',
      Authorization: 'vapid t=' + jwt + '.' + b64_(sign_(utf8_(jwt), priv)) + ', k=' + b64_(publicKey_(priv)) },
    payload: signed_(encrypt_(utf8_(JSON.stringify(message)), unb64_(device.p256dh), unb64_(device.auth), randomKey_(), randomBytes_(16))) });
  return r.getResponseCode();
}

function encrypt_(text, theirPublic, theirAuth, priv, salt) {
  const pub = publicKey_(priv), shared = bytes_(mult_(num_(priv), point_(theirPublic))[0]);
  const ikm = hmac_(hmac_(theirAuth, shared), utf8_('WebPush: info\0').concat(theirPublic, pub, [1]));
  const prk = hmac_(salt, ikm);
  const key = hmac_(prk, utf8_('Content-Encoding: aes128gcm\0').concat([1])).slice(0, 16);
  const nonce = hmac_(prk, utf8_('Content-Encoding: nonce\0').concat([1])).slice(0, 12);
  return salt.concat([0, 0, 16, 0, 65], pub, gcm_(key, nonce, text.concat([2])));
}

// bytes are plain arrays of 0-255; Apps Script's own functions want and return -128-127
const signed_ = a => a.map(x => x > 127 ? x - 256 : x);
const unsigned_ = a => Array.from(a, x => x & 255);
const utf8_ = s => unsigned_(Utilities.newBlob(s).getBytes());
const b64_ = a => Utilities.base64EncodeWebSafe(signed_(a)).replace(/=+$/, '');
const unb64_ = s => unsigned_(Utilities.base64DecodeWebSafe(s.replace(/=+$/, '') + '==='.slice((s.replace(/=+$/, '').length + 3) % 4)));
const hmac_ = (key, data) => unsigned_(Utilities.computeHmacSha256Signature(signed_(data), signed_(key)));
const sha256_ = data => unsigned_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, signed_(data)));
const randomBytes_ = n => sha256_(utf8_(Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid())).slice(0, n);
const num_ = a => BigInt('0x' + a.map(x => (x + 256).toString(16).slice(1)).join(''));
const bytes_ = n => { const h = n.toString(16).padStart(64, '0'); return h.match(/../g).map(x => parseInt(x, 16)); };

// the P-256 curve
const B0 = BigInt(0), B1 = BigInt(1), B2 = BigInt(2), B3 = BigInt(3), B4 = BigInt(4), B8 = BigInt(8);
const P = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
const N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const CURVE_B = BigInt('0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b');
const G = [BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
  BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')];
const mod_ = (a, m) => { const r = a % m; return r < B0 ? r + m : r; };
function inverse_(a, m) {
  let r0 = m, r1 = mod_(a, m), t0 = B0, t1 = B1;
  while (r1 > B0) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [t0, t1] = [t1, t0 - q * t1]; }
  return mod_(t0, m);
}
// points as [X, Y, Z] with x = X/Z^2 and y = Y/Z^3; Z = 0 is the point at infinity
function double_(p) {
  const [x, y, z] = p;
  if (z === B0) return p;
  const zz = z * z % P, yy = y * y % P, s = B4 * x * yy % P, m = B3 * (x - zz) * (x + zz) % P;
  const x3 = mod_(m * m - B2 * s, P);
  return [x3, mod_(m * (s - x3) - B8 * yy * yy, P), mod_(B2 * y * z, P)];
}
function add_(p, q) {
  if (p[2] === B0) return q;
  if (q[2] === B0) return p;
  const z1 = p[2] * p[2] % P, z2 = q[2] * q[2] % P, u1 = p[0] * z2 % P, u2 = q[0] * z1 % P;
  const s1 = p[1] * z2 * q[2] % P, s2 = q[1] * z1 * p[2] % P;
  if (u1 === u2) return s1 === s2 ? double_(p) : [B1, B1, B0];
  const h = mod_(u2 - u1, P), r = mod_(s2 - s1, P), hh = h * h % P, hhh = h * hh % P, v = u1 * hh % P;
  const x3 = mod_(r * r - hhh - B2 * v, P);
  return [x3, mod_(r * (v - x3) - s1 * hhh, P), h * p[2] * q[2] % P];
}
function mult_(k, point) {
  let out = [B1, B1, B0], p = [point[0], point[1], B1];
  for (const bit of k.toString(2)) { out = double_(out); if (bit === '1') out = add_(out, p); }
  const i = inverse_(out[2], P), ii = i * i % P;
  return [out[0] * ii % P, out[1] * ii * i % P];
}
function point_(a) {
  const x = num_(a.slice(1, 33)), y = num_(a.slice(33, 65));
  if (a.length !== 65 || a[0] !== 4 || x >= P || y >= P || mod_(y * y - x * x * x + B3 * x - CURVE_B, P) !== B0) throw new Error('Not a valid browser key');
  return [x, y];
}
function publicKey_(priv) { const p = mult_(num_(priv), G); return [4].concat(bytes_(p[0]), bytes_(p[1])); }
function randomKey_() {
  for (;;) { const b = randomBytes_(32), k = num_(b); if (k > B0 && k < N) return b; }
}
function sign_(data, priv) {
  const z = num_(sha256_(data)), d = num_(priv);
  for (;;) {
    const k = num_(hmac_(priv, sha256_(data).concat(randomBytes_(32))));
    if (k === B0 || k >= N) continue;
    const r = mod_(mult_(k, G)[0], N), s = mod_(inverse_(k, N) * (z + r * d), N);
    if (r !== B0 && s !== B0) return bytes_(r).concat(bytes_(s));
  }
}

// AES-128-GCM
const xtime_ = a => ((a << 1) ^ (a & 128 ? 0x1b : 0)) & 255;
let sbox = null;
function sbox_() {
  if (sbox) return sbox;
  sbox = [0x63];
  let p = 1, q = 1;
  do {
    p = p ^ xtime_(p);
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9;
    const r = n => ((q << n) | (q >> (8 - n))) & 255;
    sbox[p] = q ^ r(1) ^ r(2) ^ r(3) ^ r(4) ^ 0x63;
  } while (p !== 1);
  return sbox;
}
function roundKeys_(key) {
  const S = sbox_(), w = key.slice();
  let rc = 1;
  for (let i = 16; i < 176; i += 4) {
    let t = w.slice(i - 4, i);
    if (i % 16 === 0) { t = [S[t[1]] ^ rc, S[t[2]], S[t[3]], S[t[0]]]; rc = xtime_(rc); }
    for (let j = 0; j < 4; j++) w.push(w[i - 16 + j] ^ t[j]);
  }
  return w;
}
function aes_(w, block) {
  const S = sbox_();
  let s = block.map((x, i) => x ^ w[i]);
  for (let r = 1; r <= 10; r++) {
    const t = s.map((_, i) => S[s[(i + 4 * (i % 4)) % 16]]);
    if (r < 10) for (let c = 0; c < 16; c += 4) {
      const a = t.slice(c, c + 4), all = a[0] ^ a[1] ^ a[2] ^ a[3];
      for (let j = 0; j < 4; j++) t[c + j] = a[j] ^ all ^ xtime_(a[j] ^ a[(j + 1) % 4]);
    }
    s = t.map((x, i) => x ^ w[16 * r + i]);
  }
  return s;
}
function gcm_(key, nonce, text) {
  const w = roundKeys_(key), R = BigInt('0xe1000000000000000000000000000000'), TOP = BigInt(127);
  const block = n => aes_(w, nonce.concat([0, 0, n >> 8, n & 255]));
  const out = text.slice();
  for (let i = 0; i < text.length; i += 16) { const ks = block(2 + i / 16); for (let j = i; j < Math.min(i + 16, text.length); j++) out[j] ^= ks[j - i]; }
  const h = num_(aes_(w, Array(16).fill(0)));
  let y = B0;
  const mix = b => {
    const x = y ^ num_(b);
    let z = B0, v = h;
    for (let i = TOP; i >= B0; i -= B1) { if ((x >> i) & B1) z ^= v; v = v & B1 ? (v >> B1) ^ R : v >> B1; }
    y = z;
  };
  for (let i = 0; i < out.length; i += 16) mix(out.slice(i, i + 16).concat(Array(16).fill(0)).slice(0, 16));
  const bits = out.length * 8;
  mix(Array(12).fill(0).concat([bits >>> 24, (bits >> 16) & 255, (bits >> 8) & 255, bits & 255]));
  const tag = bytes_(y).slice(16), j0 = block(1);
  return out.concat(tag.map((x, i) => x ^ j0[i]));
}

// the worked example in RFC 8291, section 5: stops setUp if this copy of the code was damaged on the way
function selfTest_() {
  const got = b64_(encrypt_(utf8_('When I grow up, I want to be a watermelon'),
    unb64_('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'),
    unb64_('BTBZMqHH6r4Tts7J_aSIgg'), unb64_('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), unb64_('DGv6ra1nlYgDCS1FRnbzlw')));
  if (got !== 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
    throw new Error('The code was not copied completely. Copy the whole file again.');
}
